import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, 'src', 'data', 'pragueOsmHazards.json');
const EXISTING_INCIDENTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'incidents.json'), 'utf8'));
const ENRICHED = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'pragueEnrichedSafety.json'), 'utf8'));

const MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];

// Praha 1–15+ bbox (širší Praha včetně okrajových sídlišť)
const BBOX = '49.995,14.275,50.155,14.605';

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getDistrictLabel(lat, lng) {
  const centers = [
    ['Praha 1', 50.087, 14.421],
    ['Praha 2 – Vinohrady / Nusle', 50.072, 14.437],
    ['Praha 3 – Žižkov', 50.084, 14.462],
    ['Praha 4 – Podolí / Michle / Pankrác', 50.045, 14.442],
    ['Praha 5 – Smíchov / Barrandov', 50.056, 14.384],
    ['Praha 6 – Dejvice / Břevnov', 50.095, 14.365],
    ['Praha 7 – Holešovice / Letná', 50.102, 14.440],
    ['Praha 8 – Karlín / Libeň / Kobylisy', 50.112, 14.468],
    ['Praha 9 – Vysočany / Prosek', 50.115, 14.515],
    ['Praha 10 – Vršovice / Strašnice', 50.068, 14.482],
    ['Praha 11 – Chodov / Háje', 50.030, 14.505],
    ['Praha 12 – Modřany', 50.012, 14.415],
    ['Praha 13 – Stodůlky / Lužiny', 50.046, 14.325],
    ['Praha 14 – Černý Most / Hloubětín', 50.105, 14.560],
    ['Praha 15 – Hostivař / Horní Měcholupy', 50.050, 14.545]
  ];
  let best = centers[0][0];
  let bestD = Infinity;
  for (const [name, cLat, cLng] of centers) {
    const d = haversineMeters(lat, lng, cLat, cLng);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

async function fetchOverpass(query) {
  let lastErr = null;
  for (const url of MIRRORS) {
    try {
      console.log(`Fetching from ${url} ...`);
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 35000);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Accept': 'application/json',
          'User-Agent': 'SafePathPrague/1.0 (https://safepath-ochre.vercel.app)'
        },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal
      });
      clearTimeout(t);
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} from ${url}`);
        console.warn(lastErr.message);
        continue;
      }
      const json = await res.json();
      if (Array.isArray(json.elements)) {
        return json.elements;
      }
    } catch (err) {
      lastErr = err;
      console.warn(`Mirror failed (${url}):`, err?.message || err);
    }
  }
  throw lastErr || new Error('All Overpass mirrors failed');
}

function selectSpatiallySpread(candidates, existingPts, targetCount, minDistMeters) {
  // Rozdělíme Prahu do mřížky ~0.015° x 0.022° (~1.6km), abychom pokryli rovnoměrně všechny městské části
  const buckets = new Map();
  for (const item of candidates) {
    const gx = Math.floor(item.lat / 0.014);
    const gy = Math.floor(item.lng / 0.020);
    const key = `${gx}_${gy}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  // Uvnitř každého bucketu upřednostníme položky s konkrétním jménem
  for (const arr of buckets.values()) {
    arr.sort((a, b) => (b.hasName ? 1 : 0) - (a.hasName ? 1 : 0));
  }

  const picked = [];
  const allPts = [...existingPts];
  const keys = Array.from(buckets.keys());
  let round = 0;

  while (picked.length < targetCount) {
    let addedInRound = 0;
    for (const k of keys) {
      const arr = buckets.get(k);
      while (arr.length > 0) {
        const cand = arr.shift();
        const tooClose = allPts.some((p) => haversineMeters(p.lat, p.lng, cand.lat, cand.lng) < minDistMeters);
        if (!tooClose) {
          picked.push(cand);
          allPts.push({ lat: cand.lat, lng: cand.lng });
          addedInRound++;
          break;
        }
      }
      if (picked.length >= targetCount) break;
    }
    round++;
    if (addedInRound === 0 || round > 40) break;
  }
  return picked;
}

async function main() {
  const existingPts = [];
  for (const inc of EXISTING_INCIDENTS) {
    if (Array.isArray(inc.coordinates) && inc.coordinates.length >= 2) {
      existingPts.push({ lat: Number(inc.coordinates[0]), lng: Number(inc.coordinates[1]) });
    }
  }
  for (const acc of ENRICHED.cdvAccidents || []) {
    existingPts.push({ lat: Number(acc.lat), lng: Number(acc.lng) });
  }

  const existingOsm = fs.existsSync(OUT_FILE)
    ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'))
    : [];
  const existingOsmKeep = existingOsm
    .filter((x) => x.incident_type === 'tramvajový přechod' || x.incident_type === 'neřízený přechod')
    .map((x) => ({
      ...x,
      lat: x.coordinates[0],
      lng: x.coordinates[1],
      osmId: String(x.id).split('-').pop(),
      hasName: !x.title.includes('(')
    }));
  console.log(`Preserving ${existingOsmKeep.length} already-fetched tram/crossing OSM items.`);

  const underpassEls = await fetchOverpass(`[out:json][timeout:30];way["highway"~"footway|path|pedestrian"]["tunnel"="yes"](${BBOX});out center 1200;`);
  console.log(`Underpasses raw: ${underpassEls.length}`);
  await new Promise((r) => setTimeout(r, 2500));

  const unlitEls = await fetchOverpass(`[out:json][timeout:30];way["highway"~"footway|path"]["lit"="no"](${BBOX});out center 1500;`);
  console.log(`Unlit raw: ${unlitEls.length}`);

  const elements = [...underpassEls, ...unlitEls];
  console.log(`Total combined raw OSM elements: ${elements.length}`);

  const underpasses = [];
  const unlit = [];
  const tramCrossings = [];
  const uncontrolledCrossings = [];

  for (const el of elements) {
    const lat = Number(el.lat ?? el.center?.lat);
    const lng = Number(el.lon ?? el.center?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < 49.995 || lat > 50.155 || lng < 14.275 || lng > 14.605) continue;

    const tags = el.tags || {};
    const name = (tags.name || tags['addr:street'] || tags.description || '').trim();
    const district = getDistrictLabel(lat, lng);

    if (tags.tunnel === 'yes' && ['footway', 'path', 'pedestrian'].includes(tags.highway)) {
      underpasses.push({
        osmId: el.id,
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        hasName: Boolean(name),
        title: name ? `Podchod – ${name}` : `Pěší podchod (${district})`,
        incident_type: 'rizikový podchod',
        severity: 7,
        location_name: district,
        time_of_day: 'Po setmění (17–7)',
        source_label: 'OSM / IPR Praha • 2026',
        summary: 'Pěší podchod / krytý průchod se sníženou viditelností a omezeným výhledem do zatáčky.',
        recommendation: 'Večer upřednostněte povrchový přechod po osvětlené komunikaci.',
        category: 'incident'
      });
    } else if (tags.lit === 'no' && ['footway', 'path'].includes(tags.highway)) {
      unlit.push({
        osmId: el.id,
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        hasName: Boolean(name),
        title: name ? `Neosvětlený úsek – ${name}` : `Neosvětlená cesta / park (${district})`,
        incident_type: 'neosvětlený úsek',
        severity: 6,
        location_name: district,
        time_of_day: 'Po setmění (17–7)',
        source_label: 'OSM / IPR Praha • 2026',
        summary: 'Úsek pěší stezky nebo parkové cesty bez veřejného osvětlení evidovaný v OpenStreetMap.',
        recommendation: 'Po setmění zvolte raději osvětlený chodník podél hlavních ulic.',
        category: 'incident'
      });
    } else if (tags.railway === 'tram_crossing') {
      tramCrossings.push({
        osmId: el.id,
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        hasName: Boolean(name),
        title: name ? `Tramvajový přechod – ${name}` : `Rizikový tramvajový přechod (${district})`,
        incident_type: 'tramvajový přechod',
        severity: 7,
        location_name: district,
        time_of_day: 'Ranní a odpolední špička (7–9, 15–18)',
        source_label: 'OSM / IPR Praha • 2026',
        summary: 'Přechod přes tramvajovou trať s rizikem souběžného průjezdu souprav z obou směrů.',
        recommendation: 'Zastavte před kolejemi a ověřte, že za projíždějící tramvají nejede druhá.',
        category: 'cdv'
      });
    } else if (tags.highway === 'crossing' && tags['crossing:signals'] !== 'yes') {
      uncontrolledCrossings.push({
        osmId: el.id,
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        hasName: Boolean(name),
        title: name ? `Neřízený přechod – ${name}` : `Neřízený přechod (${district})`,
        incident_type: 'neřízený přechod',
        severity: 6,
        location_name: district,
        time_of_day: 'Ranní a odpolední špička (7–9, 15–18)',
        source_label: 'OSM / IPR Praha • 2026',
        summary: 'Přechod bez světelné signalizace vyžadující zvýšenou opatrnost při přecházení.',
        recommendation: 'Navazujte oční kontakt s řidičem a vstupujte až po zastavení vozidel.',
        category: 'cdv'
      });
    }
  }

  console.log(`Categorized: underpasses=${underpasses.length}, unlit=${unlit.length}, tram=${tramCrossings.length}, crossing=${uncontrolledCrossings.length}`);

  const chosen = [];
  const chosenPts = [...existingPts];

  const addBatch = (arr, target, minD) => {
    const picked = selectSpatiallySpread(arr, chosenPts, target, minD);
    for (const p of picked) {
      chosen.push(p);
      chosenPts.push({ lat: p.lat, lng: p.lng });
    }
    console.log(`Picked ${picked.length} (target ${target}, minD ${minD}m)`);
  };

  for (const prev of existingOsmKeep) {
    chosen.push(prev);
    chosenPts.push({ lat: prev.lat, lng: prev.lng });
  }
  addBatch(underpasses, 125, 250);
  addBatch(unlit, 125, 380);

  const finalItems = chosen.map((item, idx) => ({
    id: `osm-haz-${idx + 1}-${item.osmId}`,
    title: item.title,
    incident_type: item.incident_type,
    severity: item.severity,
    location_name: item.location_name,
    time_of_day: item.time_of_day,
    source_label: item.source_label,
    coordinates: [item.lat, item.lng],
    summary: item.summary,
    recommendation: item.recommendation,
    category: item.category
  }));

  fs.writeFileSync(OUT_FILE, JSON.stringify(finalItems, null, 2) + '\n', 'utf8');
  console.log(`WROTE ${finalItems.length} items to ${OUT_FILE}`);
  const distCounts = {};
  for (const x of finalItems) {
    distCounts[x.location_name] = (distCounts[x.location_name] || 0) + 1;
  }
  console.log('DISTRICTS:', JSON.stringify(distCounts, null, 2));
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
