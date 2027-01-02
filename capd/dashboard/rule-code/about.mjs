export const BUILT_IN = {
  obvious: [
    "Some browsers admit that a program is driving them. They set navigator.webdriver, put a headless token in the user agent, or leave their tool's variables in the page.",
    "Any one of the checks below is enough. People don't normally trip them, though your own browser will if you started it from Puppeteer or Selenium.",
  ],
  automation: [
    "Bots that want to pass as people patch the browser they run in, and the patches rarely agree with each other. Cap reads the same fact in several ways and compares the answers.",
    "Any one of the checks below is enough. Privacy extensions that rewrite the browser's own functions can trip some of them too.",
  ],
  scripted: [
    "Browsers mark every click and key press as either real input or one that a script sent. Cap counts the ones from scripts while the check runs, and three are enough.",
    "Password managers and accessibility tools sometimes click or type for people this way.",
  ],
  behavior: [
    "The widget records how the pointer moved, how long keys were held and how it was pressed. Each signal below adds to a score between 0 and 1, and Cap acts at 0.75 unless you set another limit.",
    "The weaker signals can't reach that score together, because without a strong one it stops at 0.6.",
  ],
  agents: [
    "AI agents leave marks in the page, name themselves in their user agent or sign their requests. A few are recognized by the timing of their clicks.",
    "Somebody usually asked the agent to visit, so a match doesn't mean that the visit is unwanted.",
  ],
};

export const SIGNALS = {
  webdriver_true: [
    "The web standard for browser automation has browsers set navigator.webdriver to true while a program controls them. Puppeteer, Playwright and Selenium all do this unless somebody turns it off.",
    "People only see it if they started their own browser in automation mode.",
  ],
  webdriver_stripped: [
    "Every Chromium browser has navigator.webdriver, and it's false for people. Stealth scripts sometimes delete it instead of changing its value, so Cap flags Chromium browsers where it's missing.",
  ],
  headless_token: [
    "Chrome without a window calls itself HeadlessChrome in its user agent and client hints. Cap looks for that name in both.",
  ],
  native_tamper: [
    "Functions built into the browser print as native code when you convert them to text. Cap checks a handful of them, such as WebGL's getParameter, and flags the browser if a script replaced one.",
    "Stealth scripts do this to hide what they run on, and some privacy extensions do it to hide the visitor's hardware. If only the canvas functions were replaced, Cap raises canvas_patched instead.",
  ],
  viewport_override: [
    "A browser window is taller than the page inside it, because of the tabs and the address bar. This fires when the page is exactly as big as the screen while the window claims to be even taller, which happens when a tool sets the page size itself.",
    "Phones, Brave and installed web apps are left out. A developer who emulates a device in DevTools can trip it.",
  ],
  window_exceeds_screen: [
    "Cap compares the height of the browser window with the height of the screen. A window can't be taller than the only screen it's on, but automation tools often fake one of the numbers and forget the other.",
    "It only runs on desktops where the browser says there's one monitor.",
  ],
  gecko_window_geometry: [
    "Firefox tells a page where it starts on the screen and where the window around it is. Cap flags pages that start to the left of their window or above it, because that position is impossible.",
    "Tools built on Firefox cause it when they fake the window's position without moving the page along with it.",
  ],
  geometry_quantized: [
    "Cap measures the width of a piece of text in several fonts. Those widths normally have decimals, and Camoufox rounds them to whole pixels.",
    "Some Linux, ChromeOS and Windows setups round text for real, so Cap leaves those out.",
  ],
  geometry_unmeasured: [
    "Cap measures text to tell browsers apart, and here every width came back as zero. That happens when the check runs somewhere without a layout, or when a page hides its frame.",
  ],
  gecko_contradiction: [
    "The browser behaves like Firefox but also has features that only Chromium has, such as navigator.deviceMemory. Tools that dress Firefox up as another browser make this mistake.",
  ],
  probe_incomplete: [
    "The browser sends back a fixed set of measurements, and this fires when some are missing or have the wrong type. Solvers that fake the answer without running the whole script usually leave gaps.",
    "The event lists which measurements were missing. A broken extension or a very old browser can leave gaps too.",
  ],
  cdp_console_trap: [
    "Cap logs an error object that notices when something reads it. DevTools and the tools that drive Chrome through its protocol format logged errors, so they give themselves away.",
    "People with DevTools open can trip this.",
  ],
  ua_hints_blank: [
    "Chromium describes itself in the user agent and again in client hints. Changing the user agent through automation without setting the hints leaves them empty, as nodriver does.",
    "Helium has a privacy setting that empties them too, which is why this one is low impact.",
  ],
  iframe_patched: [
    "A frame has no window until it's added to the page. The stealth plugins for Puppeteer and Playwright patch how frames behave, and that patch hands out a window too early.",
  ],
  chrome_runtime_forged: [
    "Pages in Chrome sometimes have a window.chrome.runtime object for talking to extensions. Stealth plugins build a copy of it, and its sendMessage function is an ordinary script function instead of the browser's own.",
  ],
  engine_mismatch: [
    "Browser engines print their built-in functions slightly differently, and navigator.productSub also depends on the engine. Cap compares both with the browser that the user agent names.",
    "Somebody who changes their user agent with an extension trips this as well.",
  ],
  os_mismatch: [
    "Chrome picks the color of active links from the operating system. This fires when a browser says it's on Windows but uses the color from Linux or macOS.",
    "Bots often run on Linux servers and claim Windows because most people use it.",
  ],
  timezone_override: [
    "The browser's timezone and its clock should describe the same place. Cap compares them, and tools that change the timezone often change only one of the two.",
    "Timezone extensions can cause it too. GeoSpoof has its own signal, so it doesn't raise this one.",
  ],
  solver_browser_changed: [
    "Cap remembers which user agent asked for the puzzle and compares it with the one that sent the answer. A difference suggests that one program collected puzzles and another solved them.",
  ],
  solver_network_changed: [
    "The puzzle was handed out on one network and answered from another, as happens when a solver works through rotating proxies.",
    "It also happens when a phone leaves Wi-Fi or a VPN connects halfway through. Tor and iCloud Private Relay are left out because they change networks all the time.",
  ],
  libc_mismatch: [
    "Windows answers a small calculation differently from Linux and macOS, and the answer reaches the page through the browser. Cap compares it with the operating system in the user agent.",
  ],
  editing_mismatch: [
    "Moving through text one word at a time stops in different places on Windows than on Linux and macOS. Cap tries it on a hidden piece of text and compares the result with the claimed system.",
  ],
  languages_inconsistent: [
    "navigator.languages should have at least one entry, and the first should match navigator.language. Tools that fake one and forget the other break that.",
    "Extensions that hide the visitor's languages can do it too.",
  ],
  frame_mismatch: [
    "Cap runs its check in a frame of its own and compares it with the page around it. Both are in the same browser, so their platform, brands, languages and core count should be the same.",
    "Scripts that only patch the page miss the frame. Extensions that skip some frames cause the same difference.",
  ],
  document_intercepted: [
    "Some tools catch the page on its way to the browser and serve a changed copy, which is how patchright adds its scripts. The browser records that the page arrived this way, and Cap reads it.",
  ],
  attach_shadow_patched: [
    "Websites use attachShadow to keep parts of a page closed off. Automation tools replace it so that they can reach inside, and Cap checks whether it's still the browser's own.",
    "Some extensions replace it for the same reason, so on its own it's a hint.",
  ],
  software_renderer: [
    "The browser draws 3D graphics on the processor because it has no graphics card to use. That's normal for a server or a virtual machine, which is where most bots run.",
    "People get it with old graphics drivers, on remote desktops, or with hardware acceleration turned off.",
  ],
  webgl_render_mismatch: [
    "Software renderers draw a test image with pixels that Cap recognizes. This fires when the image came from one but the browser names a real graphics card.",
  ],
  css_program_mismatch: [
    "Cap gives the browser a random calculation to work out in CSS and already knows the result. This fires when the answer is wrong or missing.",
    "Browsers from before CSS could do this, such as Chrome 124 and Safari 15.3, can leave it out.",
  ],
  answers_missing: [
    "Some of Cap's checks get an answer from every browser, such as how it writes line endings and which kind of processor it runs on. This fires when one of those answers is missing or can't be real, which happens when a solver skips a check.",
    "The event lists which answers were missing.",
  ],
  many_answers_missing: [
    "Workers, WebGL, canvas and audio can be turned off by a browser, a privacy setting or the site itself, so one missing answer is normal. This fires when at least five are missing in the same solve.",
    "A very slow device can run out of time on several of them too.",
  ],
  drawing_mismatch: [
    "Cap asks the browser to draw a random picture and knows some of the colors it should contain. A solver that makes up its answer gets those wrong or leaves the picture out.",
    "Browsers that add noise to canvas are left out, and they raise canvas_noise instead.",
  ],
  arch_mismatch: [
    "Intel and ARM processors store one special number differently, and a page can see which one it runs on. Cap compares that with the processor in the client hints.",
    "Android phones in desktop mode claim an Intel processor, so they're left out.",
  ],
  injected_globals: [
    "Cap opens a fresh, empty frame and looks for variables that no browser puts there. Automation tools add scripts to every frame, and their variables show up in the empty one too.",
    "Some extensions do the same. The event lists the names that were found.",
  ],
  devtools_variable: [
    "Tools that drive Chrome through DevTools can leave a variable called objectToInspect in the page. Browsers don't have it on their own.",
  ],
  event_trust_forged: [
    "The browser marks real clicks and key presses as trusted, and events made by a script as untrusted. Cap makes an event itself, and this fires when it comes out as trusted.",
    "Automation tools change this so that their clicks pass as a person's.",
  ],
  stealth_descriptors: [
    "Properties such as navigator.platform live in one fixed place in the browser. Cap checks whether a script defined them again somewhere else, as stealth plugins do.",
    "Extensions that hide the visitor's hardware use the same trick. The event lists the properties that changed.",
  ],
  navigator_order: [
    "Chromium lists the properties of navigator in a fixed order. One that was deleted and added back lands at the end of the list, which shows that a script replaced it.",
  ],
  shader_mismatch: [
    "Chromium translates graphics code for the system it's on, to Metal on a Mac and to Direct3D on Windows. Cap compares the result with the graphics card that the browser names.",
  ],
  webgpu_mismatch: [
    "Pages can ask for the graphics card through WebGL and again through WebGPU. Cap flags desktops where the two name different makers, since tools that fake the card often change only WebGL.",
    "Laptops with two graphics cards can answer differently for real.",
  ],
  voices_missing: [
    "Google Chrome comes with Google's own text-to-speech voices. This fires when a browser that calls itself Google Chrome has voices but none from Google, as Chromium builds do.",
  ],
  chrome_build_mismatch: [
    "Google Chrome can play H.264 video, and plain Chromium builds usually can't. Bots often run Chromium and call it Chrome.",
    "Chromium from a Linux distribution can trip this if it uses Chrome's name, so it's low impact.",
  ],
  os_platform_mismatch: [
    "Windows ends lines of text differently from Linux and macOS, and it understands addresses that start with a drive letter. Cap tests both and compares them with the operating system in the user agent.",
  ],
  screen_override: [
    "Stylesheets can ask for the size of the screen, and so can scripts. The two disagree when something changed only the script's answer, as DevTools emulation does.",
    "Brave and DuckDuckGo do this on purpose and are left out. Other privacy tools that hide the screen size can trip it.",
  ],
  keyboard_language_mismatch: [
    "Chromium can tell a page which keyboard layout is in use. This fires when the first language usually comes with an AZERTY or QWERTZ keyboard and the layout is QWERTY.",
    "Plenty of people type on a QWERTY keyboard in French or German, so it's only a weak hint.",
  ],
  event_counts_mismatch: [
    "The browser keeps its own count of clicks and key presses. Cap flags a trace that contains more real input than the browser counted, because some of it must be made up.",
  ],
  webmcp_testing: [
    "navigator.modelContextTesting only appears when somebody turns on an experimental flag for testing AI agents. Developers who work on agents have it on as well.",
  ],
  desktop_app: [
    "The page is running inside a desktop app built with Tauri or Electron. Plenty of normal apps are, so Cap doesn't check for it unless you turn it on.",
  ],
  os_fonts_mismatch: [
    "Windows always has Segoe UI, and macOS always has Helvetica Neue. Cap measures text in both and flags a browser that claims one of these systems without its font.",
    "Browsers that hide the installed fonts can trip it.",
  ],
  html_automation_attr: [
    "Some tools leave an attribute with their name on the page's root element. Cap looks for names like playwright, selenium and webdriver there.",
  ],
  automation_globals: [
    "Automation tools need helper functions in the page, and many keep them in variables with well-known names. Cap checks for those names.",
  ],
  driver_flash: [
    "nodriver and zendriver briefly draw a dot where they click. Cap watches for that dot while the check runs.",
  ],
  chromedriver_globals: [
    "ChromeDriver, which Selenium uses for Chrome, keeps its helpers in variables that start with cdc_. Cap notices when something reads them.",
  ],
  node_process: [
    "Browsers don't include Node.js. Cap looks for its process object, which shows up when a program runs the check in Node.js with a simulated page.",
    "Electron apps can have it too.",
  ],
  frame_webdriver: [
    "navigator.webdriver is true when a program controls the browser. Bots often hide it in the page and forget about new frames, so Cap opens one and reads it there.",
  ],
  math_random_fixed: [
    "Cap asks for six random numbers. This fires when all six are the same, which means that Math.random was replaced to make a run repeatable.",
  ],
  framework_globals: [
    "Selenium, PhantomJS, Nightmare and headless Chrome each put variables with known names in the page. Cap looks for those names.",
  ],
  automation_stack: [
    "An error in JavaScript lists the functions that led to it. Cap creates one and looks for the names of automation tools in the list.",
    "Cap only runs this check when the key blocks disguised bots.",
  ],
  signals_missing: [
    "Some checks have to answer in every browser, and this fires when one of them didn't. Solvers that skip part of the script leave them out.",
  ],
  embedded_browser: [
    "The page has a variable from CefSharp, which puts a Chromium browser inside a Windows app. Scrapers use it, and so do ordinary apps, so it's low impact.",
  ],
  stripped_browser: [
    "At least three of six common features, such as WebRTC and geolocation, are missing. Browsers cut down for automation often leave them out.",
    "Locked-down browsers can match, so it's low impact.",
  ],
  attack_tool_globals: [
    "The page has a variable from BeEF, a tool for attacking browsers, or from the crypto miner Coinhive. It usually means that something was injected into the page.",
  ],
  navigator_patched: [
    "Cap checks whether the language list can be overwritten, whether navigator's functions still have their own names and whether one of its values was wrapped. A script changed navigator when any of these is off.",
    "Extensions that change the user agent can trip it.",
  ],
  user_agent_changed: [
    "Cap reads the user agent twice during the check. This fires when the two answers differ, so something changed it in between.",
  ],
  plugin_prototypes_forged: [
    "The browser's plugin and file type lists are made of its own objects. This fires when a script built one of the lists.",
  ],
  signal_check_threw: [
    "A check that works in every browser stopped with an error. That happens when a script replaced something the check uses and the copy doesn't behave the same.",
  ],
  plugin_list_forged: [
    "Headless browsers used to have no plugins, so stealth scripts build a fake list. Cap checks whether the list is made of the browser's own objects.",
  ],
  request_init_engine: [
    "Each engine reads its own set of options when a page sends a request. This browser read the ones from Chrome while its user agent names another browser.",
  ],
  request_init_not_blink: [
    "Desktop Chrome reads an option called duplex whenever a page sends a request. This browser claims to be Chrome and never read it.",
  ],
  request_init_order: [
    "Browsers read request options in alphabetical order. A different order means that something other than the browser handled the request.",
    "Extensions that wrap fetch can cause it.",
  ],
  ua_header_mismatch: [
    "The browser sends its user agent in a header and shows it to scripts. Cap compares the two, because tools often change only one.",
    "Some user agent extensions change only one as well.",
  ],
  brands_header_mismatch: [
    "Chromium lists its brand in the Sec-CH-UA header and again in navigator.userAgentData. Cap flags requests where the lists differ.",
  ],
  language_header_mismatch: [
    "The first language in the Accept-Language header should be the first one in navigator.languages. Tools that fake the language often change only one of them.",
    "Extensions and proxies that rewrite the header can cause it too.",
  ],
  juggler_package: [
    "Playwright controls Firefox through an add-on called Juggler. Normal copies of Firefox don't have it, so Cap checks whether it's there.",
  ],
  chrome_object_missing: [
    "Desktop Chromium browsers have a window.chrome object, and the small headless build that Puppeteer and Playwright download doesn't.",
  ],
  worker_mismatch: [
    "A page and its background worker run in the same browser, so they should agree on the user agent, platform, timezone, languages, core count and graphics card. Cap asks both and compares them.",
    "Stealth scripts usually patch only the page. Some timezone and language extensions do the same, and they can get blocked by this. The event lists what differed.",
  ],
  interaction_synthetic_clicks: [
    "A script sent three or more clicks while the check was running. The browser marks these, so they can't be mistaken for a mouse or a finger.",
    "Accessibility tools and extensions that press buttons for people can do this too.",
  ],
  interaction_synthetic_keydowns: [
    "A script sent three or more key presses while the check was running. The browser marks these, so they can't be mistaken for a keyboard.",
    "Password managers that fill in forms can do this too.",
  ],
  host_unreachable: [
    "Cap runs in a frame and usually looks at the page around it. Here it couldn't, so the checks that need the page didn't run.",
    "It says something about how the page is set up and nothing about the visitor.",
  ],
  legacy_widget: [
    "The widget on this page is from before Cap recorded pointer and keyboard input. Update it to get those checks.",
  ],
  isolated_frame: [
    "Your page sets CAP_ISOLATE, which keeps Cap's frame away from the rest of the page. The checks that need to read the page didn't run.",
  ],
  csp_eval_blocked: [
    "Your page's content security policy doesn't allow eval. Cap skipped the checks that use it and ran the rest.",
  ],
  wasm_fallback: [
    "The browser said that it can't run WebAssembly, so Cap gave it the older SHA-256 puzzle. Cap also tests whether that's true, and a browser that lied fails the check.",
    "Some locked-down browsers turn WebAssembly off for real.",
  ],
  geo_spoofed: [
    "GeoSpoof is an extension that pretends the visitor is somewhere else by changing the location and timezone that pages see. Cap recognizes the way it rewrites the browser's functions, so this can fire while the extension is installed but switched off.",
    "The people who use it are real, so this adds nothing to any score. Anything else that rewrites the same function still gets blocked.",
  ],
  timezone_faked: [
    "The page and its background worker run in the same browser and should be in the same timezone. Extensions that fake the timezone often change only the page, so the two disagree.",
    "Some bots make the same mistake, so the difference also raises worker_mismatch, which can block. This signal only names the reason and adds nothing to any score.",
  ],
  location_faked: [
    "Pages ask for the visitor's location through navigator.geolocation. Cap checks whether a script on your page put its own functions in front of the browser's, as extensions that hide or move the location do.",
    "Some apps that open your site inside themselves do this too. Cap never asks for the location, and this adds nothing to any score.",
  ],
  user_agent_faked: [
    "Cap reads the user agent in the page and again in a background worker. Extensions that change it usually miss the worker or leave a replaced function behind.",
    "If the page and the worker disagree, that also raises worker_mismatch, which can block. This signal only names the reason and adds nothing to any score.",
  ],
  canvas_altered: [
    "Cap writes pixels it already knows to a canvas and reads them back. Privacy tools change a few of them so that websites can't use canvas images to recognize somebody.",
    "Brave does this by default, and it's the same change on every read. It adds nothing to any score.",
  ],
  canvas_noise: [
    "Cap draws the same picture twice and compares the pixels. They should be identical, but some privacy tools add new random noise on every read so that websites can't use the picture to recognize somebody.",
    "Their pictures never match twice, so these visitors get no pawprint. It adds nothing to any score.",
  ],
  canvas_patched: [
    "Websites read pictures back with toDataURL and getImageData. Cap checks whether both still belong to the browser, and this fires when a script replaced them and none of the other functions that Cap checks, apart from a masked core count.",
    "Extensions do this to stop canvas fingerprinting. It adds nothing to any score.",
  ],
  cores_masked: [
    "The page gave a number of CPU cores that isn't the real one, in a way that Cap knows from privacy tools. They change the number so that websites can't use it to recognize somebody.",
    "It adds nothing to any score. Any other difference between the page and its background worker raises worker_mismatch.",
  ],
  gpu_masked: [
    'Pages can ask WebGL for the name of the graphics card. Brave answers "Brave" and Firefox\'s fingerprinting protection answers "Mozilla", so nobody can be recognized by their hardware. This also fires when the name is blank or a number, which some extensions and builds of Chromium answer with.',
    "It adds nothing to any score.",
  ],
  audio_altered: [
    "Cap fills a sound buffer with samples it already knows and reads them back, then has the browser render a constant tone. Both should come back exactly the same, and privacy tools change them a little so that websites can't use audio to recognize somebody.",
    "Nothing is played, and it adds nothing to any score.",
  ],
  font_sizes_patched: [
    "Websites guess which fonts are installed by measuring text with offsetWidth and offsetHeight. This fires when a script replaced either of them inside Cap's own frame, where your page's code doesn't run.",
    "It adds nothing to any score.",
  ],
  clock_rounded: [
    "Firefox can round its clock to 16.667 milliseconds, one frame at 60 frames a second, so that websites can't time things precisely. Cap reads the clock throughout its checks, and this fires when every reading is a multiple of that number.",
    "Tor Browser and LibreWolf have the setting on by default, and anybody can turn it on in Firefox. It adds nothing to any score.",
  ],
  lockdown_mode: [
    "Lockdown Mode is a setting on Apple devices for people who might be targeted with spyware. It turns off WebGL, Web Audio and FileReader in the browser, and Cap checks whether all of them are missing from an Apple browser.",
    "It adds nothing to any score.",
  ],
  timezone_country_mismatch: [
    "Cap compares the browser's timezone with the timezones of the country that the IP is in. A VPN moves the IP to another country and leaves the timezone where it was.",
    "Travelers who haven't changed their clock trip this too. It adds nothing to any score.",
  ],
  bh_untrusted_activation: [
    "A script pressed the widget. The browser marks presses that didn't come from a mouse, a finger or a keyboard.",
  ],
  bh_linear_path: [
    "The pointer covered at least 60 pixels in a straight line, with every step the same length. Hands speed up, slow down and wobble.",
  ],
  bh_polynomial_path: [
    "The pointer followed a mathematically smooth curve with evenly timed steps. Tools that try to look human often move along a Bézier curve like this.",
  ],
  bh_hidden_activation: [
    "The widget was pressed while its tab was in the background, where nobody could have seen it.",
  ],
  bh_uniform_typing: [
    "At least three out of four key presses had almost the same time between them, and the keys were held for about the same time too. People type less evenly than that.",
  ],
  bh_superhuman_typing: [
    "Half of the key presses came less than 25 milliseconds after the one before, which is several times faster than people type.",
  ],
  bh_replayed: [
    "Cap keeps a hash of every interaction trace until its puzzle expires, and this one had been used already. Two people never move and press in exactly the same way.",
  ],
  bh_activation_unseen: [
    "The widget was pressed with a pointer although it had never been on screen.",
  ],
  bh_too_fast: [
    "The widget was pressed less than 120 milliseconds after it came on screen. People need longer than that to see something and react.",
  ],
  bh_screen_coords_leak: [
    "A press has a position on the page and another on the screen, and the two differ by where the window is. Input sent by automation tools often puts the same numbers in both.",
  ],
  bh_malformed: [
    "The widget sends its trace in a strict format, and this one had missing parts, impossible values or times that run backwards.",
    "The event says which part was wrong. If you see this from real people, please report it, since it can be a bug in the widget.",
  ],
  bh_missing: [
    "The answer came without an interaction trace. The current widget always sends one, so something else probably solved the puzzle.",
  ],
  bh_warp_click: [
    "The mouse jumped to the widget without crossing the space in between. Automation tools click a position directly.",
    "Remote desktops and some touchpads can look the same, so it's weak on its own.",
  ],
  bh_instant_press: [
    "The button was released less than 8 milliseconds after it was pressed. Most people hold it for longer than that, but touchpads that tap to click can be as fast.",
  ],
  bh_center_hit: [
    "The click landed within a pixel of the widget's exact center, which is where automation tools aim by default. People land there by accident now and then.",
  ],
  bh_instant_key: [
    "Enter or Space was released less than 8 milliseconds after it was pressed. Tools that send keys tend to press and release them at once.",
  ],
  bh_idle_then_act: [
    "Nothing happened on the page for at least 3 seconds, and then the mouse appeared on the widget and clicked it. Scripts that wait before they click look like this.",
  ],
  bh_touch_geometry: [
    "A finger covers a small area of the screen, and this touch was 2 pixels wide or less with a default pressure. Tools that fake touches rarely fill these in.",
    "Some touchscreens report the same values for real fingers.",
  ],
  bh_unexplained_scroll: [
    "The page scrolled without a wheel, key or touch to explain it, and the click came within 2 seconds. Automation tools scroll to a button before they press it.",
    "Pages that scroll by themselves cause it as well.",
  ],
};

const HISTORY =
  "Cap compares each login with the account's own history, so it stays quiet until there is some.";
const PATTERN =
  "It looks at accounts together, so one person who mistypes a password doesn't trip it.";

export const ACCOUNT = {
  new_device: [
    "The account logged in before, and never with this device.",
    "People buy new phones and laptops, so it's worth few points on its own.",
  ],
  new_country: [
    "The IP is in a country the account has never been used from.",
    `${HISTORY} Travel and VPNs cause it too.`,
  ],
  new_isp: [
    "The IP belongs to a network provider the account has never used.",
    "Mobile data, a hotel or a new office is enough, so it's worth few points.",
  ],
  new_os: [
    "The user agent names an operating system the account has never used.",
    HISTORY,
  ],
  new_language: [
    "The browser's language isn't one the account has used before.",
    HISTORY,
  ],
  new_device_type: [
    "The account was only used on one kind of device, for example a phone, and now it's on another.",
    HISTORY,
  ],
  impossible_travel: [
    `Cap works out how far apart two events are and how fast somebody would have to travel between them. It fires when the distance passes your limit and the speed passes 1,000 km/h, which is faster than a passenger plane.`,
    "IPs that belong to a VPN, a proxy, Tor or a datacenter are left out, because they don't say where the person is.",
  ],
  multiple_accounts_per_device: [
    "One device used several accounts within 24 hours.",
    "Families and shared computers do this too, so raise the limit if your visitors share devices.",
  ],
  multiple_aliases_per_email: [
    "Several accounts lead to the same mailbox. Cap removes plus tags and Gmail's dots before it compares addresses, so name+1 and name+2 count as one mailbox.",
  ],
  account_ring: [
    "The account shares devices, IPs or email aliases with at least 4 others, and together they scored as a ring. People who run many accounts at once end up in a group like that.",
  ],
  signup_surge: [
    "Your site got more signups in 5 minutes than your limit, and at least five times as many as usual.",
    "A launch or a post that takes off does the same.",
  ],
  high_activity_account: [
    "Somebody tried to log in to the account, or asked for codes for it, more often than your limit within an hour.",
  ],
  high_activity_ip: [
    "One IP tried many accounts and most of the attempts failed, or it asked for a lot of codes. Both have to pass your limits within an hour.",
    "Offices and mobile networks put many people behind one IP. That's why the share of failed logins counts too.",
  ],
  login_ip_mismatch: [
    "The login came from a different network from the one that solved the puzzle, as happens when a bot buys its answers.",
    "It can also mean that your server sends Cap its own address instead of the visitor's.",
  ],
  high_activity_device: [
    "One device made more attempts within an hour than your limit, across any number of accounts.",
  ],
  busy_network_browser: [
    "More accounts than your limit logged in from one IP within 24 hours, all with the same browser version and language. Cap only counts browsers that it couldn't tell apart by their pawprint.",
    "Schools and offices with identical computers look the same, so it's worth few points.",
  ],
  busy_ip: [
    "More accounts than your limit logged in or signed up from one IP within 24 hours. They don't have to fail.",
    "Offices, schools and mobile networks share IPs too, so it's worth few points.",
  ],
  blocked_user_ip: [
    "Somebody on your block list tried to log in or sign up from this IP in the last 7 days.",
    "Cap ignores it on an IP that many accounts share, because the blocked user is probably a stranger there.",
  ],
  disposable_email_domain: [
    "The address belongs to a temporary mail service. Cap checks a list of known domains, the domains you block, and whether the domain's mail goes to a server that temporary mail services use.",
  ],
  fraudulent_email_domain: [
    "Cap keeps a list of domains whose accounts turned out bad. A domain lands on it when at least 80% of its account traffic over 7 days was.",
  ],
  generated_email: [
    "The part before the @ looks like a machine made it. Cap looks for long runs of consonants, few vowels, hexadecimal strings, mostly digits and rows of keys next to each other.",
    "Names from some languages have long consonant runs, so it adds few points to a login.",
  ],
  invalid_email: [
    "The address breaks the rules for email addresses, or its domain is reserved for examples and can't receive mail.",
  ],
  low_quality_email: [
    "The address is for a role, such as noreply or admin, or its name is very long, or it's a free address with a word like test or spam in it.",
  ],
  unreachable_email: [
    "Cap looks the domain up in DNS, and it has no mail server and no address. Mail to it can't arrive.",
    "Cap remembers the answer, and the first lookup runs in the background, so the first signup from a domain may pass without this.",
  ],
  relay_email: [
    "The address forwards mail to a hidden one, through a service such as Hide My Email, DuckDuckGo, Firefox Relay, SimpleLogin or addy.io.",
    "Many people use these for privacy, so it's worth few points.",
  ],
  subaddressed_email: [
    "The address has a plus tag, Gmail dots or a Fastmail subdomain, so the same mailbox can have many addresses.",
    "People use these to sort their mail, so it's worth few points.",
  ],
  headless_browser: [
    "A browser check found that a program is driving the browser. Any of the signals below is enough, and so is a user agent that says HeadlessChrome.",
  ],
  bot_behavior: [
    "The pointer or keyboard input looked scripted, or the interaction score was high enough to call the visitor a bot. Any of the signals below is enough.",
  ],
  spoofed_device: [
    "The browser isn't what it says it is. Any of the signals below is enough.",
    "Some privacy extensions trip these. The ones under Privacy tools on the Protection page don't count here.",
  ],
  emulated_device: [
    "The size of the window, the page or the screen doesn't add up, as when a desktop browser pretends to be a phone. Any of the signals below is enough.",
  ],
  replayed_device_data: [
    "The interaction trace was used before, so somebody recorded one real visit and sent it again.",
  ],
  missing_device_data: [
    "The browser's measurements were incomplete, or the interaction trace was missing.",
    "It adds few points because broken extensions and old browsers can cause it.",
  ],
  invalid_device_data: [
    "The interaction trace had values that the widget can't produce, so something else probably wrote it.",
  ],
  solver_browser_changed: [
    "The browser that asked for the puzzle had a different user agent from the one that answered it. Bots that buy their answers look like this.",
  ],
  solver_network_changed: [
    "The puzzle was handed out on one network and answered from another.",
    "Phones that leave Wi-Fi do this all the time, so it's worth few points.",
  ],
  http_client_library: [
    "The user agent belongs to a program such as curl or a Python library, which people don't use to log in.",
    "If your server calls Cap itself, make sure that it passes on the visitor's user agent.",
  ],
  datacenter_ip: [
    "The IP belongs to a hosting company. Most people connect from home, work or a phone, and bots usually run on servers.",
    "Company VPNs can have datacenter IPs too.",
  ],
  tor_ip: ["The IP is a Tor exit, so the visitor's real address is hidden."],
  vpn_access: [
    "The IP belongs to a known VPN. Plenty of people use one, so it's worth few points.",
  ],
  proxy_ip: [
    "The IP is on a list of known proxies, which bots use to change their address.",
  ],
  leaked_credentials: [
    "This exact email and password appeared in a known data breach, so anybody could have it.",
    "Ask the person for a new password even if the login was theirs.",
  ],
  new_network_after_failures: [
    "The account had several failed logins within 24 hours, and now a network it never used is logging in. That's what a guessed password looks like.",
    "Somebody who forgot their password while traveling looks the same.",
  ],
  network_unknown_accounts: [
    "One IP, or the range around it, keeps trying accounts that don't exist, and most of its logins fail. People who test stolen lists do this, since most of the names on them have no account with you.",
  ],
  password_spray: [
    "The same password failed on many accounts within an hour. Somebody is trying one common password everywhere, which keeps the failures for each account low.",
    "Your server sends Cap a short tag of the password, so Cap never sees the password.",
  ],
  account_many_failures: [
    "The account had more failed logins within 24 hours than your limit.",
    "Cap never locks the account, because that would let anybody lock somebody else out.",
  ],
  account_many_networks: [
    "Logins for one account came from more networks within an hour than your limit, as happens when somebody guesses passwords through rotating proxies.",
  ],
  account_many_success_networks: [
    "The account logged in from more networks within 24 hours than your limit. A shared or sold account looks like this.",
  ],
  dormant_new_country: [
    "Nobody used the account for longer than your limit, and it came back from a country it has never been in. Old accounts often have old passwords that leaked somewhere.",
  ],
  dormant_new_network: [
    "Nobody used the account for at least a year, and it came back from a new network in a country it has used before.",
  ],
  unfamiliar_login: [
    "The network provider is new to the account, and so is the country, the operating system or the kind of device. One of these alone happens all the time, and together they're unusual.",
  ],
  new_device_login: [
    "Somebody logged in with a password on a device the account has never used. A login with a passkey or a code doesn't count, since those prove more than a password does.",
  ],
  sensitive_unproven: [
    "Somebody asked for one of the changes you marked as sensitive, from a browser that never proved it belongs to the account's owner.",
  ],
  email_domain_burst: [
    "More signups came from one email domain within an hour than your limit. Gmail, Outlook, Hotmail, Yahoo and iCloud are left out.",
    "A school or company that signs everybody up at once looks the same.",
  ],
  ip_many_signups: [
    "One IP created more accounts within an hour than your limit.",
    "Classrooms, offices and mobile networks share an IP, so raise the limit if you expect them.",
  ],
  ip_many_send_accounts: [
    "One IP asked for codes or sign-in links for more accounts within an hour than your limit. Somebody could be checking which accounts exist, or flooding people with mail.",
  ],
  account_many_sends: [
    "A device that the account doesn't know asked for too many codes or sign-in links. Cap counts them per network, so somebody else's requests don't stop the owner from getting a code.",
  ],
  sms_toll_fraud: [
    "Fraudsters make sites text numbers that they earn money from. Cap looks for many accounts, many countries or many neighboring numbers from one place within an hour.",
  ],
  phone_many_sms: [
    "One phone number got more texts within an hour than your limit, and a device the account doesn't know asked for them.",
  ],
  phone_paid_number: [
    "The code went to a premium-rate, shared-cost or personal number. Texts to those cost more, and their owner can earn money from them.",
  ],
  credential_stuffing: [
    "Somebody is trying a list of stolen logins on your site. Cap notices it when failed logins jump across the whole site, when one network tries many accounts, or when one password fails on many of them.",
    PATTERN,
  ],
  site_under_attack: [
    "Failed logins on your whole site jumped within 5 minutes, or many of the logins were for accounts that don't exist. Cap compares both with what's normal for your site.",
    "A broken login page can look like an attack.",
  ],
  site_stuffing: [
    "Over the last hour your site had far more failed logins than usual, and at least one in five was for an account that doesn't exist.",
    PATTERN,
  ],
  network_many_accounts: [
    "One network provider tried more accounts within an hour than your limit, and at least ten times as many as usual for it.",
    PATTERN,
  ],
  ip_many_accounts: [
    "One IP tried more accounts within an hour than your limit, and most of the logins failed.",
    PATTERN,
  ],
  ip_many_sends: [
    "One IP asked for more codes or sign-in links within an hour than your limit.",
  ],
  high_takeover_risk: [
    "Every signal adds points to the takeover score of a login. This fires when the score passes your limit on a device that the account doesn't know, and no other check had asked for a code yet.",
  ],
  high_abuse_risk: [
    "Every signal adds points to the abuse score of a signup. This fires when the score passes your limit and no other check had asked for a code yet.",
  ],
};

for (const [reason, signal] of [
  ["email_alias_reuse", "multiple_aliases_per_email"],
  ["email_disposable", "disposable_email_domain"],
  ["email_relay", "relay_email"],
  ["email_subaddress", "subaddressed_email"],
  ["email_generated", "generated_email"],
  ["email_invalid", "invalid_email"],
  ["email_unreachable", "unreachable_email"],
  ["email_fraudulent", "fraudulent_email_domain"],
  ["email_low_quality", "low_quality_email"],
])
  ACCOUNT[reason] = [
    ...ACCOUNT[signal],
    "Your email settings asked for a code or blocked the visitor because of it.",
  ];

const AGENTS = {
  "gemini-in-chrome": [
    "Gemini clicks within a pixel of the exact center, a few milliseconds after the pointer gets there. Cap recognizes that timing.",
    "Other tools that click the same way could match, so Cap treats this as a good guess.",
  ],
  "brave-leo": [
    "Leo clicks with the same code as Gemini in Chrome, so the timing is the same. Cap calls it Leo when the browser is Brave.",
  ],
  "cdp-automation": [
    "Playwright and Puppeteer move the pointer straight to the button, then press and release it almost at once. Cap recognizes a press that comes within 6 milliseconds and lasts less than 4.",
  ],
};
const TRACES = {
  AGENT_MARKS: (name) =>
    `${name} adds its own elements or variables to a page that it works on, and Cap looks for them while the check runs.`,
  UA_TOKENS: (name) => `${name} names itself in its user agent.`,
  SIGNATURE: (name) =>
    `Requests from ${name} have a Signature-Agent header that says who sent them.`,
  click: (name) =>
    `Cap also knows the timing of its clicks, which is enough for a guess when ${name} left nothing else behind.`,
};

export const agentAbout = (id, name, keys) => {
  if (AGENTS[id]) return AGENTS[id];
  const said = name.split(" (")[0];
  return Object.entries(TRACES)
    .filter(([kind]) => keys.some((key) => key.startsWith(kind)))
    .map(([, tell]) => tell(said));
};
