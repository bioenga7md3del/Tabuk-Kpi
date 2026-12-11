// js/db.js

// 1. استدعاء المكتبات
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getDatabase, ref, set, get, update, remove, child, serverTimestamp } 
    from "https://www.gstatic.com/firebasejs/10.8.1/firebase-database.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence,
    browserSessionPersistence, updatePassword }
    from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

// 2. إعدادات مشروعك (كما هي من ملفك)
const firebaseConfig = {
    apiKey: "AIzaSyAyq5cYOWnLp1VuYKRZ_EDl03BYroaVBVI",
    authDomain: "tabuk-kpi-restore.firebaseapp.com",
    databaseURL: "https://tabuk-kpi-restore-default-rtdb.firebaseio.com",
    projectId: "tabuk-kpi-restore",
    storageBucket: "tabuk-kpi-restore.firebasestorage.app",
    messagingSenderId: "451669399138",
    appId: "1:451669399138:web:ce2567c7c02024d7ffa33b",
    measurementId: "G-R636S5F3DV"
};

// 3. تهيئة الاتصال
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const dbRef = ref(db);

// --- الدوال العامة الجديدة (التي يبحث عنها app.js) ---

// 1. جلب البيانات (يحل مشكلة getData error)
export async function getData(path) {
    try {
        const snapshot = await get(child(dbRef, path));
        if (snapshot.exists()) {
            return snapshot.val();
        } else {
            console.warn("لا توجد بيانات في المسار:", path);
            return null;
        }
    } catch (error) {
        console.error("خطأ في جلب البيانات:", error);
        return null;
    }
}

// 2. حفظ بيانات جديدة (يحل محل set)
export async function saveData(path, data) {
    try {
        await set(ref(db, path), data);
    } catch (error) {
        console.error("خطأ في الحفظ:", error);
        throw error;
    }
}

// 3. تحديث بيانات (يحل محل updateContract وغيرها)
export async function updateData(path, updates) {
    try {
        await update(ref(db, path), updates);
    } catch (error) {
        console.error("خطأ في التحديث:", error);
        throw error;
    }
}

// 4. حذف بيانات
export async function deleteData(path) {
    try {
        await remove(ref(db, path));
    } catch (error) {
        console.error("خطأ في الحذف:", error);
        throw error;
    }
}

// 5. دالة النسخ الاحتياطي (التي طلبناها)
export function getAllData() {
    return get(ref(db, 'app_db_v2'));
}
// 6. تسجيل الدخول عبر Firebase Authentication
// لكل صلاحية حساب واحد في Firebase (Authentication > Users).
// إن غيّرت أي بريد هنا فغيّره أيضاً في قواعد قاعدة البيانات (database.rules.json).
export const ROLE_EMAILS = {
    super: 'kpi-super@ophctabuk.com',
    medical: 'kpi-medical@ophctabuk.com',
    non_medical: 'kpi-nonmedical@ophctabuk.com',
    viewer: 'kpi-viewer@ophctabuk.com'
};

const auth = getAuth(app);
// الجلسة تنتهي بإغلاق التبويب (كالسلوك السابق)
// إن رفض المتصفح هذا الوضع نوقف الدخول بدل أن تبقى الجلسة محفوظة بعد إغلاق التبويب
const persistenceReady = setPersistence(auth, browserSessionPersistence)
    .then(() => true)
    .catch(e => { console.error('session persistence', e); return false; });

export function roleFromUser(user) {
    if (!user || !user.email) return null;
    const email = user.email.toLowerCase();
    return Object.keys(ROLE_EMAILS).find(r => ROLE_EMAILS[r] === email) || null;
}

export async function signIn(role, password) {
    if (!(await persistenceReady)) throw { code: 'app/persistence-failed' };
    const cred = await signInWithEmailAndPassword(auth, ROLE_EMAILS[role], password);
    return roleFromUser(cred.user);
}

export function signOutUser() {
    return signOut(auth);
}

// يُستدعى مرة واحدة عند فتح الصفحة لاستعادة الجلسة إن وُجدت
export function onUserChanged(callback) {
    return onAuthStateChanged(auth, callback);
}

// تغيير كلمة مرور الحساب المسجّل حالياً
export function changeMyPassword(newPassword) {
    if (!auth.currentUser) return Promise.reject(new Error('not-signed-in'));
    return updatePassword(auth.currentUser, newPassword);
}

// 7. ختم زمني من السيرفر (يُستخدم في تسجيل وقت تحديث المستخلص)
export function serverTs() {
    return serverTimestamp();
}
