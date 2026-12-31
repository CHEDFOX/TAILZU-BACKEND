/**
 * THE WORDS SITES SIGN PEOPLE IN BY, for the scripts that run on the page (phone.ts), where no model can be asked.
 *
 *   SIGN_IN_JS   functions for a script: `label(el)` what a button or link says, `saysIn(l)` it offers a sign-in, `saysOut(l)` it signs
 *                out, `byOther(l)` a sign-in by another company ("Continue with Google"), `inAddress(a)` / `outAddress(a)` a link whose
 *                address is a sign-in's or a sign-out's, `about(a)` an article's, `otherDoor(s)` one that is a seller's, an agent's, the
 *                company's own people's, or whoever writes the site's (WordPress's own)
 *
 * THE ADDRESS COUNTS AS MUCH AS THE WORDS. A link to /login is a sign-in in any language, so the lists only have to help where a site
 * wrote a button with no address on it. A phrase is matched whole ("Member Login", "Login / Register"), never inside another word.
 */

/** In languages written with spaces between words: matched as whole words. */
const SPACED = [
  "sign in", "signin", "log in", "login", "log on", "logon", "anmelden", "einloggen", "iniciar sesión", "iniciar sesion", "inicia sesión", "ingresar", "acceder",
  "entrar", "fazer login", "acessar", "iniciar sessão", "se connecter", "connexion", "s identifier", "identifiez vous", "accedi", "inloggen", "aanmelden",
  "giriş yap", "oturum aç", "masuk", "log masuk", "đăng nhập", "zaloguj", "zaloguj się", "войти", "вход", "увійти", "logga in", "logg inn", "logg på", "log ind",
  "přihlásit", "prihlásiť sa", "bejelentkezés", "autentificare", "kirjaudu", "σύνδεση",
];
/** In the rest, wherever they stand. */
const RUNNING = [
  "लॉग इन", "लॉगिन", "लॉगइन", "साइन इन", "লগ ইন", "লগইন", "সাইন ইন", "உள்நுழை", "లాగిన్", "లాగ్ ఇన్", "ಲಾಗಿನ್", "ಲಾಗ್ ಇನ್", "ലോഗിൻ", "ലോഗിന്‍", "લૉગિન", "લોગિન", "ਲਾਗਇਨ", "ਲੌਗਇਨ", "لاگ ان",
  "تسجيل الدخول", "دخول", "ورود", "התחבר", "כניסה", "ログイン", "サインイン", "登录", "登入", "登錄", "로그인", "เข้าสู่ระบบ", "ลงชื่อเข้าใช้",
];
/** A label with a sign-in's words that is about something else. */
const NOT_ONE = ["history", "activity", "another", "switch", "alert", "alerts", "trouble", "help", "how", "issue", "issues", "security", "settings", "stay", "out"];
const OUT = ["sign out", "signout", "log out", "logout", "log off", "abmelden", "ausloggen", "cerrar sesión", "sair", "se déconnecter", "déconnexion", "esci", "uitloggen", "çıkış yap", "keluar", "wyloguj", "выйти", "logga ut", "logg ut", "log ud", "đăng xuất"];
const OUT_RUNNING = ["लॉग आउट", "लॉगआउट", "साइन आउट", "تسجيل الخروج", "התנתק", "ログアウト", "サインアウト", "退出登录", "登出", "로그아웃", "ออกจากระบบ"];

/** A script's own notes stay here: what travels to the phone is the code (its scripts are held to a size there). */
export const lean = (js: string): string => js.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//")).join("\n");

export const SIGN_IN_JS = `
  var IN_W = ${JSON.stringify(SPACED)}, IN_R = ${JSON.stringify(RUNNING)}, NOT_W = ${JSON.stringify(NOT_ONE)}, OUT_W = ${JSON.stringify(OUT)}, OUT_R = ${JSON.stringify(OUT_RUNNING)};
  function tidy(s) { s = String(s || ""); try { s = s.normalize("NFC"); } catch (e) {} return s.replace(/[^\\p{L}\\p{M}\\p{N}\\/ ]+/gu, " ").replace(/\\s+/g, " ").trim(); }
  function label(el) { return tidy(el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || "").slice(0, 200); }
  function has(l, words, running) {
    var w = " " + l.toLowerCase().replace(/\\//g, " ").replace(/\\s+/g, " ") + " ";
    return words.some(function (x) { return w.indexOf(" " + x + " ") >= 0; }) || (running || []).some(function (x) { return l.indexOf(x) >= 0; });
  }
  function saysIn(l) { return l.length > 0 && l.length <= 42 && has(l, IN_W, IN_R) && !has(l, NOT_W); }
  function saysOut(l) { return l.length > 0 && l.length <= 42 && has(l, OUT_W, OUT_R); }
  function byOther(l) { return l.length <= 60 && /\\b(google|apple|facebook|microsoft|github|linkedin|sso|truecaller|whatsapp|amazon|yahoo)\\b/i.test(l) && (/\\b(continue|sign ?up|register) (with|using)\\b/i.test(l) || has(l, IN_W, IN_R)); }
  // Something written about signing in ("/blog/a-login-bug") is not a sign-in.
  function about(a) { return /\\/(blogs?|news|articles?|posts?|stories|help|support|docs?|faqs?|wiki|guides?)\\/|\\/20\\d\\d\\//i.test(a); }
  function inAddress(a) { return !about(a) && /(^|[\\/_.-])(log-?_?in|sign-?_?in|log-?on|anmelden)([\\/?#_.-]|$)/i.test(a) && !/add|switch|another/i.test(a) && !outAddress(a); }
  function outAddress(a) { return /(log|sign)[-_]?(out|off)/i.test(a); }
  function otherDoor(s) { return /(^|[^a-z])(sellers?|partners?|merchants?|vendors?|agen(ts?|cy|cies)|employees?|staff|corporate|affiliates?|drivers?|recruiters?|employers?|investors?|careers|developers?)([^a-z]|$)|wp-(login|admin)/i.test(s); }
  function there(href) { try { var u = new URL(href, location.href); return u.protocol === "https:" ? u.pathname : ""; } catch (e) { return ""; } }`;
