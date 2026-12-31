const bylines = {
  en: [
    "We’re quickly verifying your browser.",
    "No action is required on your end.",
    "Turn on JavaScript to continue.",
  ],
  es: [
    "Estamos verificando tu navegador.",
    "No tienes que hacer nada.",
    "Activa JavaScript para continuar.",
  ],
  fr: [
    "Nous vérifions rapidement votre navigateur.",
    "Vous n’avez rien à faire.",
    "Activez JavaScript pour continuer.",
  ],
  de: [
    "Wir überprüfen kurz Ihren Browser.",
    "Sie müssen nichts tun.",
    "Aktivieren Sie JavaScript, um fortzufahren.",
  ],
  pt: [
    "Estamos verificando seu navegador rapidamente.",
    "Você não precisa fazer nada.",
    "Ative o JavaScript para continuar.",
  ],
  it: [
    "Stiamo verificando rapidamente il tuo browser.",
    "Non devi fare nulla.",
    "Attiva JavaScript per continuare.",
  ],
  ru: [
    "Мы быстро проверяем ваш браузер.",
    "От вас ничего не требуется.",
    "Включите JavaScript, чтобы продолжить.",
  ],
  ja: [
    "ブラウザを確認しています。",
    "操作は必要ありません。",
    "続行するには JavaScript を有効にしてください。",
  ],
  zh: [
    "正在快速验证您的浏览器。",
    "您无需进行任何操作。",
    "请启用 JavaScript 以继续。",
  ],
  hi: [
    "हम आपके ब्राउज़र की जल्दी से जाँच कर रहे हैं।",
    "आपको कुछ करने की ज़रूरत नहीं है।",
    "जारी रखने के लिए JavaScript चालू करें।",
  ],
  ar: [
    "نتحقق من متصفحك بسرعة.",
    "لا يلزمك فعل أي شيء.",
    "فعّل JavaScript للمتابعة.",
  ],
};

const redirecting = {
  en: "Redirecting…",
  es: "Redirigiendo…",
  fr: "Redirection…",
  de: "Weiterleitung…",
  pt: "Redirecionando…",
  it: "Reindirizzamento…",
  ru: "Перенаправление…",
  ja: "リダイレクト中…",
  zh: "正在跳转…",
  hi: "रीडायरेक्ट किया जा रहा है…",
  ar: "جارٍ إعادة التوجيه…",
};

const failures = {
  en: [
    "We couldn’t verify your browser.",
    "Access denied",
    "This site blocked your request.",
  ],
  es: [
    "No pudimos verificar tu navegador.",
    "Acceso denegado",
    "Este sitio bloqueó tu solicitud.",
  ],
  fr: [
    "Nous n’avons pas pu vérifier votre navigateur.",
    "Accès refusé",
    "Ce site a bloqué votre requête.",
  ],
  de: [
    "Wir konnten Ihren Browser nicht überprüfen.",
    "Zugriff verweigert",
    "Diese Website hat Ihre Anfrage blockiert.",
  ],
  pt: [
    "Não conseguimos verificar seu navegador.",
    "Acesso negado",
    "Este site bloqueou sua solicitação.",
  ],
  it: [
    "Non siamo riusciti a verificare il tuo browser.",
    "Accesso negato",
    "Questo sito ha bloccato la tua richiesta.",
  ],
  ru: [
    "Не удалось проверить ваш браузер.",
    "Доступ запрещён",
    "Этот сайт заблокировал ваш запрос.",
  ],
  ja: [
    "ブラウザを確認できませんでした。",
    "アクセスが拒否されました",
    "このサイトはリクエストをブロックしました。",
  ],
  zh: ["无法验证你的浏览器。", "访问被拒绝", "此网站已阻止你的请求。"],
  hi: [
    "हम आपके ब्राउज़र को सत्यापित नहीं कर सके।",
    "पहुँच अस्वीकृत",
    "इस साइट ने आपका अनुरोध ब्लॉक कर दिया।",
  ],
  ar: ["تعذّر علينا التحقق من متصفحك.", "تم رفض الوصول", "حظر هذا الموقع طلبك."],
};

const reasons = {
  en: [
    "Let’s try that again",
    "Something got in the way while we were checking your browser.",
    "It looks like you lost your internet connection.",
    "We couldn’t check your browser",
    "A browser extension or another program might be getting in the way. Try turning extensions off, or open this page in a different browser.",
    "Try again",
    "If you think this is a mistake, let the site owner know.",
    "Details",
    "Reference ID",
  ],
  es: [
    "Volvamos a intentarlo",
    "Algo falló mientras revisábamos tu navegador.",
    "Parece que perdiste la conexión a internet.",
    "No pudimos revisar tu navegador",
    "Una extensión u otro programa podría estar interfiriendo. Desactiva las extensiones o abre esta página en otro navegador.",
    "Reintentar",
    "Si crees que es un error, avísale al dueño del sitio.",
    "Detalles",
    "ID de referencia",
  ],
  fr: [
    "Réessayons",
    "Un problème est survenu pendant la vérification de votre navigateur.",
    "Vous semblez avoir perdu votre connexion internet.",
    "Nous n’avons pas pu vérifier votre navigateur",
    "Une extension ou un autre programme bloque peut-être la vérification. Désactivez vos extensions ou ouvrez cette page dans un autre navigateur.",
    "Réessayer",
    "Si vous pensez qu’il s’agit d’une erreur, prévenez le propriétaire du site.",
    "Détails",
    "ID de référence",
  ],
  de: [
    "Versuchen wir es noch einmal",
    "Bei der Überprüfung Ihres Browsers ist etwas dazwischengekommen.",
    "Ihre Internetverbindung scheint unterbrochen zu sein.",
    "Wir konnten Ihren Browser nicht überprüfen",
    "Eine Erweiterung oder ein anderes Programm stört möglicherweise. Deaktivieren Sie Erweiterungen oder öffnen Sie die Seite in einem anderen Browser.",
    "Erneut versuchen",
    "Wenn Sie das für einen Fehler halten, sagen Sie dem Betreiber der Website Bescheid.",
    "Details",
    "Referenz-ID",
  ],
  pt: [
    "Vamos tentar de novo",
    "Algo atrapalhou enquanto verificávamos seu navegador.",
    "Parece que você perdeu a conexão com a internet.",
    "Não conseguimos verificar seu navegador",
    "Uma extensão ou outro programa pode estar atrapalhando. Desative as extensões ou abra esta página em outro navegador.",
    "Tentar de novo",
    "Se você acha que é um engano, avise o dono do site.",
    "Detalhes",
    "ID de referência",
  ],
  it: [
    "Riproviamo",
    "Qualcosa ha interferito durante la verifica del browser.",
    "Sembra che la connessione a internet si sia interrotta.",
    "Non siamo riusciti a verificare il browser",
    "Un’estensione o un altro programma potrebbe interferire. Disattiva le estensioni o apri questa pagina in un altro browser.",
    "Riprova",
    "Se pensi che sia un errore, avvisa il proprietario del sito.",
    "Dettagli",
    "ID di riferimento",
  ],
  ru: [
    "Давайте попробуем ещё раз",
    "Во время проверки браузера что-то помешало.",
    "Похоже, пропало подключение к интернету.",
    "Не удалось проверить браузер",
    "Возможно, мешает расширение или другая программа. Отключите расширения или откройте страницу в другом браузере.",
    "Повторить",
    "Если вы считаете это ошибкой, сообщите владельцу сайта.",
    "Подробнее",
    "ID обращения",
  ],
  ja: [
    "もう一度試してみましょう",
    "ブラウザの確認中に問題が起きました。",
    "インターネット接続が切れたようです。",
    "ブラウザを確認できませんでした",
    "拡張機能や別のプログラムが妨げている可能性があります。拡張機能をオフにするか、別のブラウザでこのページを開いてください。",
    "再試行",
    "誤りだと思われる場合は、サイトの管理者にお知らせください。",
    "詳細",
    "参照 ID",
  ],
  zh: [
    "我们再试一次",
    "检查浏览器时出了点问题。",
    "你的网络连接似乎断开了。",
    "我们无法检查你的浏览器",
    "可能是浏览器扩展或其他程序在干扰。请关闭扩展，或换一个浏览器打开此页面。",
    "重试",
    "如果你认为这是误判，请告知网站所有者。",
    "详情",
    "参考 ID",
  ],
  hi: [
    "चलिए फिर से कोशिश करते हैं",
    "आपके ब्राउज़र की जाँच करते समय कुछ रुकावट आ गई।",
    "लगता है आपका इंटरनेट कनेक्शन टूट गया।",
    "हम आपके ब्राउज़र की जाँच नहीं कर सके",
    "कोई ब्राउज़र एक्सटेंशन या दूसरा प्रोग्राम रुकावट डाल रहा हो सकता है। एक्सटेंशन बंद करें या यह पेज दूसरे ब्राउज़र में खोलें।",
    "फिर से कोशिश करें",
    "अगर आपको लगता है कि यह गलती है, तो साइट के मालिक को बताएँ।",
    "विवरण",
    "संदर्भ ID",
  ],
  ar: [
    "لنحاول مرة أخرى",
    "حدث شيء ما أثناء التحقق من متصفحك.",
    "يبدو أن اتصالك بالإنترنت انقطع.",
    "تعذّر علينا التحقق من متصفحك",
    "قد تكون إضافة أو برنامج آخر يعيق التحقق. أوقف الإضافات أو افتح هذه الصفحة في متصفح آخر.",
    "إعادة المحاولة",
    "إذا كنت تعتقد أن هذا خطأ، فأخبر مالك الموقع.",
    "التفاصيل",
    "المعرّف المرجعي",
  ],
};

const nojsText = {
  en: [
    "Turn on JavaScript to continue",
    "This site checks your browser before letting you in, and that check needs JavaScript. Turn it on, then reload this page.",
    "How do I turn it on?",
    "Chrome, Edge, Brave: open Settings, go to Privacy and security, then Site settings, then JavaScript, and allow it.",
    "Safari: open Settings, go to Security on a Mac or Safari then Advanced on iPhone, and turn on JavaScript.",
    "Firefox: if you use an extension like NoScript, allow this site in it.",
    "Reload page",
  ],
  es: [
    "Activa JavaScript para continuar",
    "Este sitio revisa tu navegador antes de dejarte pasar, y esa revisión necesita JavaScript. Actívalo y vuelve a cargar la página.",
    "¿Cómo lo activo?",
    "Chrome, Edge, Brave: abre Configuración, ve a Privacidad y seguridad, luego Configuración de sitios, luego JavaScript, y permítelo.",
    "Safari: abre Ajustes, ve a Seguridad en Mac o a Safari y luego Avanzado en iPhone, y activa JavaScript.",
    "Firefox: si usas una extensión como NoScript, permite este sitio en ella.",
    "Recargar página",
  ],
  fr: [
    "Activez JavaScript pour continuer",
    "Ce site vérifie votre navigateur avant de vous laisser entrer, et cette vérification a besoin de JavaScript. Activez-le, puis rechargez la page.",
    "Comment l’activer ?",
    "Chrome, Edge, Brave : ouvrez Paramètres, allez dans Confidentialité et sécurité, puis Paramètres des sites, puis JavaScript, et autorisez-le.",
    "Safari : ouvrez Réglages, allez dans Sécurité sur Mac, ou Safari puis Avancé sur iPhone, et activez JavaScript.",
    "Firefox : si vous utilisez une extension comme NoScript, autorisez ce site dans celle-ci.",
    "Recharger la page",
  ],
  de: [
    "Aktivieren Sie JavaScript, um fortzufahren",
    "Diese Website prüft Ihren Browser, bevor sie Sie hereinlässt, und dafür braucht sie JavaScript. Aktivieren Sie es und laden Sie die Seite neu.",
    "Wie aktiviere ich es?",
    "Chrome, Edge, Brave: Öffnen Sie die Einstellungen, dann Datenschutz und Sicherheit, dann Website-Einstellungen, dann JavaScript, und erlauben Sie es.",
    "Safari: Öffnen Sie die Einstellungen, dann Sicherheit auf dem Mac oder Safari und dann Erweitert auf dem iPhone, und aktivieren Sie JavaScript.",
    "Firefox: Wenn Sie eine Erweiterung wie NoScript nutzen, erlauben Sie diese Website darin.",
    "Seite neu laden",
  ],
  pt: [
    "Ative o JavaScript para continuar",
    "Este site verifica seu navegador antes de deixar você entrar, e essa verificação precisa de JavaScript. Ative-o e recarregue a página.",
    "Como eu ativo?",
    "Chrome, Edge, Brave: abra Configurações, vá em Privacidade e segurança, depois Configurações do site, depois JavaScript, e permita.",
    "Safari: abra Ajustes, vá em Segurança no Mac ou em Safari e depois Avançado no iPhone, e ative o JavaScript.",
    "Firefox: se você usa uma extensão como o NoScript, permita este site nela.",
    "Recarregar página",
  ],
  it: [
    "Attiva JavaScript per continuare",
    "Questo sito controlla il browser prima di farti entrare, e il controllo richiede JavaScript. Attivalo e ricarica la pagina.",
    "Come lo attivo?",
    "Chrome, Edge, Brave: apri Impostazioni, vai su Privacy e sicurezza, poi Impostazioni sito, poi JavaScript, e consentilo.",
    "Safari: apri Impostazioni, vai su Sicurezza su Mac oppure Safari e poi Avanzate su iPhone, e attiva JavaScript.",
    "Firefox: se usi un’estensione come NoScript, consenti questo sito al suo interno.",
    "Ricarica la pagina",
  ],
  ru: [
    "Включите JavaScript, чтобы продолжить",
    "Этот сайт проверяет браузер перед входом, и для проверки нужен JavaScript. Включите его и перезагрузите страницу.",
    "Как его включить?",
    "Chrome, Edge, Brave: откройте Настройки, затем Конфиденциальность и безопасность, Настройки сайтов, JavaScript, и разрешите его.",
    "Safari: откройте Настройки, затем Безопасность на Mac или Safari и Дополнения на iPhone, и включите JavaScript.",
    "Firefox: если вы используете расширение вроде NoScript, разрешите в нём этот сайт.",
    "Перезагрузить страницу",
  ],
  ja: [
    "続けるには JavaScript をオンにしてください",
    "このサイトは入室前にブラウザを確認しており、その確認には JavaScript が必要です。オンにしてから、このページを再読み込みしてください。",
    "オンにする方法",
    "Chrome・Edge・Brave：設定を開き、プライバシーとセキュリティ、サイトの設定、JavaScript の順に進んで許可します。",
    "Safari：設定を開き、Mac ではセキュリティ、iPhone では Safari の詳細に進んで JavaScript をオンにします。",
    "Firefox：NoScript などの拡張機能を使っている場合は、このサイトを許可してください。",
    "ページを再読み込み",
  ],
  zh: [
    "请开启 JavaScript 以继续",
    "此网站会在你进入前检查浏览器，而这项检查需要 JavaScript。请开启它，然后刷新此页面。",
    "如何开启？",
    "Chrome、Edge、Brave：打开设置，进入隐私和安全，然后网站设置，再到 JavaScript，选择允许。",
    "Safari：打开设置，在 Mac 上进入安全性，在 iPhone 上进入 Safari 的高级，然后开启 JavaScript。",
    "Firefox：如果你在用 NoScript 之类的扩展，请在其中允许此网站。",
    "刷新页面",
  ],
  hi: [
    "आगे बढ़ने के लिए JavaScript चालू करें",
    "यह साइट आपको अंदर आने देने से पहले आपके ब्राउज़र की जाँच करती है, और इस जाँच के लिए JavaScript ज़रूरी है। इसे चालू करें, फिर यह पेज रीलोड करें।",
    "इसे कैसे चालू करें?",
    "Chrome, Edge, Brave: सेटिंग खोलें, निजता और सुरक्षा में जाएँ, फिर साइट सेटिंग, फिर JavaScript, और इसे अनुमति दें।",
    "Safari: सेटिंग खोलें, Mac पर सुरक्षा या iPhone पर Safari और फिर उन्नत में जाएँ, और JavaScript चालू करें।",
    "Firefox: अगर आप NoScript जैसा एक्सटेंशन इस्तेमाल करते हैं, तो उसमें इस साइट को अनुमति दें।",
    "पेज रीलोड करें",
  ],
  ar: [
    "فعّل JavaScript للمتابعة",
    "يتحقق هذا الموقع من متصفحك قبل السماح لك بالدخول، ويحتاج هذا التحقق إلى JavaScript. فعّله ثم أعد تحميل الصفحة.",
    "كيف أفعّله؟",
    "Chrome وEdge وBrave: افتح الإعدادات، ثم الخصوصية والأمان، ثم إعدادات المواقع، ثم JavaScript، واسمح به.",
    "Safari: افتح الإعدادات، ثم الأمان على Mac أو Safari ثم متقدم على iPhone، وفعّل JavaScript.",
    "Firefox: إذا كنت تستخدم إضافة مثل NoScript، فاسمح لهذا الموقع فيها.",
    "إعادة تحميل الصفحة",
  ],
};

const panel = ({ icon, title, why, ray, retry, details, refLabel }) =>
  `<div class="notice" role="alert"><div><div class="notice-body"><div class="notice-head">${icon}<div class="notice-text"><b>${title}</b><p class="why">${why}</p></div></div>${retry ? `<button type="button" class="again">${retry}</button>` : ""}<details class="more"><summary>${details}</summary><p>${refLabel} <span>${ray}</span></p></details></div></div></div>`;

const crossIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M8.5 8.5l7 7m0-7l-7 7"/></svg>`;
const alertIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M12 7v6.5m0 3.5v.01"/></svg>`;

const widgetLang = { zh: "zh-cn" };

const verifyingLabels = {
  en: "Verifying…",
  es: "Verificando…",
  fr: "Vérification…",
  de: "Wird überprüft…",
  pt: "Verificando…",
  it: "Verifica in corso…",
  ru: "Проверка…",
  ja: "確認中…",
  zh: "正在验证…",
  hi: "सत्यापित हो रहा है…",
  ar: "جارٍ التحقق…",
};

export const pickLang = (acceptLanguage = "") => {
  for (const part of acceptLanguage.split(",")) {
    const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    if (bylines[code]) return code;
  }
  return "en";
};

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

const hexLuma = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return null;
  const [r, g, b] = m[1].match(/../g).map((x) => Number.parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

const minify = (html) =>
  html
    .replace(/\n\s*/g, "\n")
    .replace(/>\n</g, "><")
    .replace(/([{};,])\n/g, "$1");

const styles = minify(`*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center;align-content:center;gap:calc(var(--z,1) * 22px);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;padding:16px}
.stage{zoom:var(--z,1)}
.ring{padding:11px;border-radius:27px;border:1px solid color-mix(in srgb,var(--fg) 6%,transparent);width:310px;opacity:0;scale:.985;animation:in 400ms cubic-bezier(.22,1,.36,1) forwards}
.card{--line:color-mix(in srgb,var(--fg) 12%,var(--bg));border-radius:15px;border:1px solid var(--line);background:color-mix(in srgb,var(--fg) 3%,transparent);overflow:hidden}
.brand{display:flex;align-items:center;gap:15px;padding:14px 14px 13px}
.logo{position:relative;width:26px;height:26px;flex-shrink:0;border-radius:7px;background:var(--accent);color:var(--on);display:grid;place-items:center;font-size:12px;font-weight:600;overflow:hidden}
.logo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--bg)}
.logo img[hidden]{display:none}
.name{min-width:0}
.name b{display:block;font-weight:500;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.name span{display:block;font-size:13px;color:color-mix(in srgb,var(--fg) 64%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
cap-widget{display:block;height:58px;margin:0 -1px -1px;--cap-widget-width:calc(100% + 2px);--cap-border-radius:15px;--cap-border-color:var(--line);--cap-background:var(--bg);--cap-color:var(--fg)}
.credit{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.foot{display:grid;justify-items:center;gap:calc(var(--z,1) * 10px)}
.ray{margin:0;font-size:calc(var(--z,1) * 11.5px);color:color-mix(in srgb,var(--fg) 64%,transparent);opacity:0;translate:0 3px;transition:opacity 500ms ease,translate 500ms cubic-bezier(.22,1,.36,1)}
.ray span{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;user-select:all}
.ray.shown{opacity:1;translate:0 0}
.notice{display:grid;grid-template-rows:0fr;margin:0 -1px -1px;transition:grid-template-rows 420ms cubic-bezier(.22,1,.36,1)}
.notice>div{overflow:hidden;min-height:0}
.notice-body{display:grid;gap:14px;padding:16px 14px 12px;background:var(--bg);border:1px solid var(--line);border-radius:15px;opacity:0;visibility:hidden;transition:opacity 260ms ease,visibility 260ms}
.notice-head{display:flex;align-items:flex-start;gap:15px}
.notice svg{width:25px;height:25px;flex-shrink:0;fill:none;stroke:color-mix(in srgb,var(--fg) 55%,var(--bg));stroke-width:1.6;stroke-linecap:round}
.notice-text{min-width:0;display:grid;gap:4px;padding-top:2px}
.notice b{font-weight:500;font-size:15px;line-height:1.3}
.why{margin:0;font-size:13.5px;line-height:1.45;color:color-mix(in srgb,var(--fg) 62%,var(--bg))}
.again{width:100%;height:38px;font:inherit;font-size:14px;font-weight:500;color:var(--bg);background:var(--fg);border:0;border-radius:9px;cursor:pointer;transition:opacity 150ms ease,scale 150ms ease}
@media (hover:hover){.again:hover{opacity:.88}}
.again:active{scale:.98}
.again:focus-visible{outline:2px solid color-mix(in srgb,var(--fg) 45%,var(--bg));outline-offset:2px}
.more{font-size:12px;color:color-mix(in srgb,var(--fg) 64%,var(--bg))}
.more summary{cursor:pointer;width:max-content;list-style:none;padding:2px 0}
.more summary::-webkit-details-marker{display:none}
.more summary::after{content:"";display:inline-block;width:5px;height:5px;margin-block:0 2px;margin-inline-start:7px;border:solid currentColor;border-width:0 1.5px 1.5px 0;rotate:45deg;transition:rotate 200ms ease}
.more[open] summary::after{rotate:225deg;margin-bottom:-1px}
.more p{margin:6px 0 2px}
.more span{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;user-select:all;color:var(--fg)}
.failed .notice{grid-template-rows:1fr}
.failed .notice-body{opacity:1;visibility:visible;transition-delay:120ms}
cap-widget{transition:height 420ms cubic-bezier(.22,1,.36,1),opacity 90ms ease}
.failed cap-widget{height:0;opacity:0;pointer-events:none}
.nojs{grid-template-rows:1fr}
.nojs .notice-body{opacity:1;visibility:visible}
a.again{display:grid;place-items:center;text-decoration:none}
.more ul{margin:8px 0 2px;padding-inline-start:16px;display:grid;gap:6px;line-height:1.45;color:color-mix(in srgb,var(--fg) 62%,var(--bg))}
.foot{transition:opacity 300ms ease}
body:has(.failed) .foot{opacity:0;visibility:hidden}
.byline{margin:0;max-width:34ch;line-height:1.45;text-wrap:balance;font-size:calc(var(--z,1) * 13px);color:color-mix(in srgb,var(--fg) 64%,transparent);text-align:center}
@keyframes in{to{opacity:1;scale:1}}`);

const script = minify(`const root=document.documentElement;
const fit=()=>root.style.setProperty("--z",Math.min(1.2,Math.max(.75,(innerWidth-32)/310)));
fit();
addEventListener("resize",fit);
if(c.follow){const m=matchMedia("(prefers-color-scheme: dark)");const set=()=>root.classList.toggle("dark",m.matches);set();m.addEventListener("change",set)}
const img=document.querySelector(".logo img");
if(img){const show=()=>img.naturalWidth>1?(img.hidden=false):img.remove();img.onload=show;img.onerror=()=>img.remove();if(img.complete)show()}
const w=document.querySelector("cap-widget");
if(!w)return;
const rayLine=document.querySelector(".ray");
const card=document.querySelector(".card");
const why=document.querySelector(".why");
const title=document.querySelector(".notice b");
const again=document.querySelector(".again");
let reason="";
let slow=setTimeout(()=>rayLine.classList.add("shown"),4000);
let wasm=false;
try{wasm=WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0]))}catch{}
let fellBack=!wasm&&c.fallback;
let pre=wasm?c.challenge:null;
if(!c.redeem)window.CAP_CUSTOM_FETCH=(u,o={})=>{
  const url=String(u);
  if(url.split("?")[0].endsWith("/challenge")){
    if(pre)return Promise.resolve(new Response(JSON.stringify(pre),{headers:{"content-type":"application/json"}}));
    if(fellBack)return fetch(url+(url.includes("?")?"&":"?")+"fallback=sha256",o);
  }
  pre=null;
  const h=new Headers(o.headers);
  h.set("x-cap-ray",c.ray);
  return fetch(url,{...o,headers:h}).then(async(r)=>{
    if(!r.ok&&url.split("?")[0].endsWith("/redeem"))reason=(await r.clone().json().catch(()=>null))?.reason??"";
    return r;
  },(e)=>{reason="network";throw e});
};
const still=document.createElement("style");
still.nonce=c.nonce;
still.textContent=".label{transition:none!important}";
customElements.whenDefined("cap-widget").then(()=>w.shadowRoot?.append(still));
let tries=0;
const start=()=>new Cap({apiEndpoint:c.api},w).solve().catch(()=>{});
const fail=()=>{
  clearTimeout(slow);
  still.remove();
  const kind=!navigator.onLine||reason==="network"?"network":/^(instr_automated|behavior_agent|behavior_automated)/.test(reason)?"automated":"generic";
  why.textContent=c.why[kind];
  title.textContent=kind==="automated"?c.titles.automated:c.titles.generic;
  card.classList.add("failed");
};
again.addEventListener("click",()=>{
  card.classList.remove("failed");
  tries=0;
  reason="";
  rayLine.classList.remove("shown");
  slow=setTimeout(()=>rayLine.classList.add("shown"),4000);
  w.reset?.();
  setTimeout(start,300);
});
const retry=()=>{
  pre=null;
  if(++tries>2)return fail();
  w.reset?.();
  setTimeout(start,400*tries);
};
w.addEventListener("solve",()=>{still.remove();clearTimeout(slow)},{capture:true});
w.addEventListener("error",()=>{
  if(c.fallback&&!fellBack&&!c.redeem){fellBack=true;pre=null;setTimeout(start,50);return}
  retry();
});
const go=async(token)=>{
  if(c.preview)return;
  if(c.redeem){
    const r=await fetch(c.redeem,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token}),credentials:"same-origin"}).catch(()=>null);
    if(!r?.ok)return retry();
  }
  location.replace(c.redir);
};
w.addEventListener("solve",(e)=>go(e.detail.token));
customElements.whenDefined("cap-widget").then(start);`);

export const renderPage = ({
  site,
  prefix,
  api,
  redir,
  lang = "en",
  nonce,
  byline,
  redeem,
  preview = false,
  challenge = null,
  ray = "",
  denied = false,
  fallback = false,
}) => {
  const [, deniedTitle, deniedLine] = failures[lang] ?? failures.en;
  const [
    oops,
    whyGeneric,
    whyNetwork,
    titleAutomated,
    whyAutomated,
    retryLabel,
    contact,
    detailsLabel,
    refLabel,
  ] = reasons[lang] ?? reasons.en;
  const [line1, line2] = bylines[lang] ?? bylines.en;
  const [njTitle, njWhy, njHow, njChrome, njSafari, njFirefox, njReload] =
    nojsText[lang] ?? nojsText.en;
  const nojsPanel = `<div class="notice nojs"><div><div class="notice-body"><div class="notice-head"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M12 7v6.5m0 3.5v.01"/></svg><div class="notice-text"><b>${esc(njTitle)}</b><p class="why">${esc(njWhy)}</p></div></div><a class="again" href="">${esc(njReload)}</a><details class="more"><summary>${esc(njHow)}</summary><ul><li>${esc(njChrome)}</li><li>${esc(njSafari)}</li><li>${esc(njFirefox)}</li></ul></details></div></div></div>`;
  const text =
    byline === undefined
      ? `${esc(line1)}<br>${esc(line2)}`
      : byline === false
        ? ""
        : esc(byline);
  const bgImage = site.backgroundImage
    ? String(site.backgroundImage).replace(/["\\\n\r<>]/g, "")
    : "";
  const customCss = site.css ? String(site.css).replace(/<\/style/gi, "") : "";
  const siteMode = hexLuma(site.background) != null;
  const forcedDark = siteMode ? hexLuma(site.background) < 128 : null;
  const accentLuma = hexLuma(site.accent);
  const rootClass = [siteMode ? "site" : "", forcedDark ? "dark" : ""]
    .filter(Boolean)
    .join(" ");
  const rootStyle = [
    siteMode ? `--site-bg:${site.background}` : "",
    accentLuma != null
      ? `--accent:${site.accent};--on:${accentLuma > 170 ? "#000" : "#fff"}`
      : "",
  ]
    .filter(Boolean)
    .join(";");
  const initial = esc([...(site.name || site.domain || "?")][0].toUpperCase());
  const config = {
    redir,
    redeem,
    api,
    follow: !siteMode,
    preview,
    challenge,
    ray,
    fallback,
    why: { generic: whyGeneric, network: whyNetwork, automated: whyAutomated },
    titles: { generic: oops, automated: titleAutomated },
    nonce,
  };
  const verifying = verifyingLabels[lang] ?? verifyingLabels.en;

  return `${minify(`<!doctype html>
<html lang="${lang}"${lang === "ar" ? ' dir="rtl"' : ""}${rootClass ? ` class="${rootClass}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(site.name || site.domain)}</title>
<meta name="description" content="${esc(site.domain)}">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#161718" media="(prefers-color-scheme: dark)">
<meta name="referrer" content="same-origin">
<link rel="icon" href="${esc(site.icon)}">${denied ? "" : `\n<link rel="preload" href="${esc(prefix)}cap.min.js" as="script" nonce="${nonce}">\n<link rel="preload" href="${esc(prefix)}hashwx.wasm" as="fetch" type="application/wasm" crossorigin>`}
<style nonce="${nonce}">
:root{--fg:#18181b;--bg:#fff;--accent:color-mix(in srgb,var(--fg) 8%,transparent);--on:var(--fg);color-scheme:light}
:root.dark{--fg:#fff;--bg:#161718;color-scheme:dark;--cap-color:#e8e8ea;--cap-spinner-background-color:#2a2a2e;--cap-spinner-color:#ddd;--cap-checkbox-border:1px solid rgb(255 255 255 / 30%);--cap-checkbox-background:transparent;--cap-troubleshoot-color:#8ab4ff}${config.follow ? `\n@media (prefers-color-scheme:dark){:root{--fg:#fff;--bg:#161718;color-scheme:dark;--cap-color:#e8e8ea;--cap-spinner-background-color:#2a2a2e;--cap-spinner-color:#ddd;--cap-checkbox-border:1px solid rgb(255 255 255 / 30%);--cap-checkbox-background:transparent;--cap-troubleshoot-color:#8ab4ff}}` : ""}
:root.site{--bg:var(--site-bg)}${rootStyle ? `\n:root{${rootStyle}}` : ""}
`)}${styles}${minify(`@media (prefers-reduced-motion:reduce){.ring{animation:none;opacity:1;scale:1}.ray,.notice,.notice-body,cap-widget,.foot{transition:none;translate:none}}${bgImage ? `\nbody{background:var(--bg) url("${bgImage}") center/cover fixed}\n.ring{background:var(--bg)}\n.foot p{background:var(--bg);padding:7px 12px;border-radius:11px}` : ""}${customCss ? `\n${customCss}` : ""}
</style>${denied ? "" : `\n<noscript><style nonce="${nonce}">cap-widget,.notice:not(.nojs),.foot{display:none}</style></noscript>`}
</head>
<body>
<div class="stage"><div class="ring"><div class="card${denied ? " failed" : ""}">
<div class="brand"><div class="logo" aria-hidden="true">${initial}${site.icon ? `<img alt="" src="${esc(site.icon)}" hidden>` : ""}</div><div class="name"><b>${esc(site.name)}</b>${site.domain && site.domain !== site.name ? `<span>${esc(site.domain)}</span>` : ""}</div></div>
${
  denied
    ? panel({
        icon: crossIcon,
        title: esc(deniedTitle),
        why: `${esc(deniedLine)} ${esc(contact)}`,
        ray: esc(ray),
        details: esc(detailsLabel),
        refLabel: esc(refLabel),
      })
    : `<cap-widget data-cap-api-endpoint="${esc(config.api)}" data-cap-lang="${widgetLang[lang] ?? lang}" data-cap-i18n-initial-state="${esc(verifying)}" data-cap-i18n-verifying-label="${esc(verifying)}"${preview ? "" : ` data-cap-i18n-solved-label="${esc(redirecting[lang] ?? redirecting.en)}"`} data-cap-disable-haptics></cap-widget>${panel({ icon: alertIcon, title: esc(oops), why: esc(whyGeneric), ray: esc(ray), retry: esc(retryLabel), details: esc(detailsLabel), refLabel: esc(refLabel) })}<noscript>${nojsPanel}</noscript>`
}
</div></div></div>
<a class="credit" href="https://trycap.dev" tabindex="-1" aria-hidden="true">Cap, the open-source CAPTCHA alternative</a>
<div class="foot">
${denied ? "" : `${text ? `<p class="byline">${text}</p>` : ""}<p class="ray">Ray ID <span>${esc(ray)}</span></p>`}
</div>
${
  denied
    ? ""
    : `<script nonce="${nonce}">
window.CAP_CUSTOM_HASHWX_URL=${json(`${prefix}hashwx.wasm`)};
window.CAP_CUSTOM_WASM_URL=${json(`${prefix}cap_wasm_bg.wasm`)};
window.CAP_SCRIPT_NONCE=${json(nonce)};
window.CAP_CSS_NONCE=${json(nonce)};
</script>
<script nonce="${nonce}" src="${esc(prefix)}cap.min.js"></script>`
}
<script nonce="${nonce}">
(()=>{
const c=${json(config)};
`)}${script}${minify(`})();
</script>
</body>
</html>`)}`;
};
