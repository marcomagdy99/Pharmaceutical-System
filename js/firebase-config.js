// Firebase Configuration for PharmaCare Production
const firebaseConfig = {
  apiKey: "AIzaSyCyoVHyxo2iTPP17B4ZD9__2rm75GSQdgU",
  authDomain: "pharmacare-ab4b6.firebaseapp.com",
  projectId: "pharmacare-ab4b6",
  storageBucket: "pharmacare-ab4b6.firebasestorage.app",
  messagingSenderId: "664099283692",
  appId: "1:664099283692:web:1d470ac957243305553bc9",
  measurementId: "G-WT3TE870HM"
};

const IS_DEMO_MODE = false;
window.firebaseConfig = firebaseConfig;
window.IS_DEMO_MODE = IS_DEMO_MODE;
// On Vercel the frontend proxies /api/* to the backend (vercel.json rewrites),
// so API calls stay same-origin. Other hosts (Firebase copy, local files)
// call the backend directly.
window.PHARMA_API_BASE = (typeof location !== "undefined" && location.hostname.endsWith(".vercel.app"))
  ? location.origin
  : "https://pharmacare-backend-iota.vercel.app";
window.USE_SUPABASE_BACKEND = true;
// Cookie mode: same-origin proxy hosts keep the session in an HttpOnly
// cookie; the frontend stores only a sentinel, never the token itself.
window.PHARMA_COOKIE_MODE = (typeof location !== "undefined" && location.hostname.endsWith(".vercel.app"));
window.PHARMA_SESSION_SENTINEL = "cookie-session";
window.PHARMA_ENTITY_API = true;
window.PHARMA_SALES_API = true;
window.PHARMA_CLAIMS_API = true;
