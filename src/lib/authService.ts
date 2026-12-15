import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  signOut,
  deleteUser,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { ref, set, get, onValue, remove } from 'firebase/database';
import { auth, db } from './firebase';

export interface ParentProfile {
  uid: string;
  email: string | null;
  role: 'parent';
  createdAt: number;
}

/**
 * Zaregistruje nového rodiče e-mailem a heslem.
 * Po registraci vytvoří uzel v databázi /users/${user.uid} s profilem rodiče.
 */
export async function registerParent(email: string, password: string): Promise<User> {
  const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const user = userCredential.user;

  try {
    // Vytvoření uzlu v Realtime Database
    await set(ref(db, `users/${user.uid}`), {
      uid: user.uid,
      email: user.email,
      role: 'parent',
      createdAt: Date.now()
    });
  } catch (dbError) {
    console.warn('Upozornění při ukládání profilu rodiče do databáze:', dbError);
  }

  return user;
}

/**
 * Přihlásí rodiče e-mailem a heslem.
 */
export async function loginParent(email: string, password: string): Promise<User> {
  const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return userCredential.user;
}

/**
 * Odhlásí aktuálně přihlášeného rodiče.
 */
export async function logoutParent(): Promise<void> {
  await signOut(auth);
}

/**
 * Odešle e-mail pro obnovení zapomenutého hesla s přesměrováním přímo do SafePath aplikace.
 */
export async function resetParentPassword(email: string): Promise<void> {
  const origin = typeof window !== 'undefined' && window.location.origin
    ? window.location.origin
    : 'https://safepath-ochre.vercel.app';

  const actionCodeSettings = {
    url: `${origin}/?mode=resetPassword`,
    handleCodeInApp: true,
  };

  await sendPasswordResetEmail(auth, email.trim(), actionCodeSettings);
}

/**
 * Ověří jednorázový kód pro obnovu hesla z e-mailu a vrátí e-mailovou adresu uživatele.
 */
export async function verifyResetCode(oobCode: string): Promise<string> {
  return await verifyPasswordResetCode(auth, oobCode);
}

/**
 * Potvrdí obnovu hesla a uloží nové heslo pro daný oobCode.
 */
export async function confirmNewPassword(oobCode: string, newPassword: string): Promise<void> {
  await confirmPasswordReset(auth, oobCode, newPassword);
}

/**
 * Sleduje změny stavu přihlášení uživatele v reálném čase.
 * Vrací funkci pro odhlášení posluchače (unsubscribe).
 */
export function subscribeToAuthChanges(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

/**
 * Uloží spárovaný 6místný kód dítěte trvale pod účet rodiče:
 * /users/${parentUid}/pairedChildren/${childCode}: true
 */
export async function savePairedChildToParent(parentUid: string, childCode: string): Promise<void> {
  if (!parentUid || !childCode) return;
  const childRef = ref(db, `users/${parentUid}/pairedChildren/${childCode}`);
  await set(childRef, true);
}

/**
 * Odebere spárované dítě z účtu rodiče.
 */
export async function removePairedChildFromParent(parentUid: string, childCode: string): Promise<void> {
  if (!parentUid || !childCode) return;
  const childRef = ref(db, `users/${parentUid}/pairedChildren/${childCode}`);
  await remove(childRef);
}

/**
 * Načte všechna spárovaná zařízení (kódy) patřící k účtu rodiče.
 */
export async function getPairedChildren(parentUid: string): Promise<string[]> {
  if (!parentUid) return [];
  const snapshot = await get(ref(db, `users/${parentUid}/pairedChildren`));
  if (snapshot.exists()) {
    const val = snapshot.val();
    return Object.keys(val || {});
  }
  return [];
}

/**
 * Poslouchá změny v seznamu spárovaných dětí rodiče v reálném čase.
 */
export function subscribeToParentPairedChildren(
  parentUid: string,
  callback: (childCodes: string[]) => void
): () => void {
  if (!parentUid) {
    callback([]);
    return () => {};
  }
  const userChildrenRef = ref(db, `users/${parentUid}/pairedChildren`);
  return onValue(userChildrenRef, (snapshot) => {
    if (snapshot.exists()) {
      const val = snapshot.val();
      callback(Object.keys(val || {}));
    } else {
      callback([]);
    }
  });
}

/**
 * Překlad chybových kódů Firebase Auth do přátelských českých hlášení.
 */
export function getAuthErrorMessage(error: any): string {
  if (!error) return 'Došlo k neznámé chybě.';
  const code = error.code || '';

  switch (code) {
    case 'auth/email-already-in-use':
      return 'Tento e-mail je již zaregistrován.';
    case 'auth/invalid-email':
      return 'Neplatný formát e-mailové adresy.';
    case 'auth/missing-email':
      return 'Zadejte prosím e-mailovou adresu.';
    case 'auth/expired-action-code':
      return 'Platnost odkazu pro obnovení hesla vypršela. Požádejte prosím o nový odkaz.';
    case 'auth/invalid-action-code':
      return 'Odkaz pro obnovení hesla je neplatný nebo již byl použit.';
    case 'auth/weak-password':
      return 'Heslo musí mít alespoň 6 znaků.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'Nesprávné heslo nebo e-mail.';
    case 'auth/user-not-found':
      return 'Účet s tímto e-mailem nebyl nalezen.';
    case 'auth/user-disabled':
      return 'Tento uživatelský účet byl zablokován.';
    case 'auth/too-many-requests':
      return 'Příliš mnoho neúspěšných pokusů. Zkuste to prosím za chvíli.';
    case 'auth/network-request-failed':
      return 'Chyba připojení k internetu. Zkontrolujte síťové připojení.';
    case 'auth/requires-recent-login':
      return 'Pro trvalé smazání účtu se prosím nejprve odhlaste a znovu přihlaste.';
    default:
      return error.message || 'Nastala chyba při ověřování. Zkuste to prosím znovu.';
  }
}

/**
 * Trvale smaže účet rodiče, spárovaná sezení dětí ve Firebase i lokální data v prohlížeči.
 * Ošetřuje případný požadavek Firebase Auth na čerstvé přihlášení (auth/requires-recent-login).
 */
export async function deleteParentAccountAndData(): Promise<void> {
  const user = auth.currentUser;
  const codesToDelete = new Set<string>();

  if (typeof window !== 'undefined') {
    const pairedLocal = window.localStorage.getItem('safepath_paired_child_code');
    const childLocal = window.localStorage.getItem('safepath_child_code');
    if (pairedLocal) codesToDelete.add(pairedLocal);
    if (childLocal) codesToDelete.add(childLocal);
  }

  if (user) {
    try {
      const pairedCodes = await getPairedChildren(user.uid);
      pairedCodes.forEach((c) => codesToDelete.add(c));
    } catch {
      // Pokračovat i při výpadku čtení seznamu
    }

    await Promise.all(
      Array.from(codesToDelete).map((code) =>
        remove(ref(db, `sessions/${code}`)).catch(() => undefined)
      )
    );

    try {
      await remove(ref(db, `users/${user.uid}`));
    } catch {
      // Pokračovat ke smazání Auth účtu
    }

    try {
      await deleteUser(user);
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        throw new Error('Pro trvalé smazání účtu se prosím nejprve odhlaste a znovu přihlaste (bezpečnostní ověření).');
      }
      throw err;
    }
  } else {
    await Promise.all(
      Array.from(codesToDelete).map((code) =>
        remove(ref(db, `sessions/${code}`)).catch(() => undefined)
      )
    );
  }

  if (typeof window !== 'undefined') {
    window.localStorage.clear();
  }

  try {
    await signOut(auth);
  } catch {
    // Účet již mohl být smazán
  }
}
