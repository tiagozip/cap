import attackGlobals from "./sources/attackGlobals.js";
import automationMarkers from "./sources/automationMarkers.js";
import createElementOverride from "./sources/createElementOverride.js";
import cssTrigonometry from "./sources/cssTrigonometry.js";
import deviceMemory from "./sources/deviceMemory.js";
import eventIsTrusted from "./sources/eventIsTrusted.js";
import fontList from "./sources/fontList.js";
import frameWebdriver from "./sources/frameWebdriver.js";
import getterToStringTrap from "./sources/getterToStringTrap.js";
import hardwareConcurrency from "./sources/hardwareConcurrency.js";
import instanceOverrides from "./sources/instanceOverrides.js";
import intlLocale from "./sources/intlLocale.js";
import languages from "./sources/languages.js";
import languagesWritable from "./sources/languagesWritable.js";
import mathRandom from "./sources/mathRandom.js";
import mathResults from "./sources/mathResults.js";
import mimeTypePrototypes from "./sources/mimeTypePrototypes.js";
import monochromeDepth from "./sources/monochromeDepth.js";
import nanSignByte from "./sources/nanSignByte.js";
import navigatorMethodNames from "./sources/navigatorMethodNames.js";
import nodeProcess from "./sources/nodeProcess.js";
import oscpu from "./sources/oscpu.js";
import pdfViewerEnabled from "./sources/pdfViewerEnabled.js";
import platform from "./sources/platform.js";
import pluginIntegrity from "./sources/pluginIntegrity.js";
import pluginPrototypes from "./sources/pluginPrototypes.js";
import radioFontFamily from "./sources/radioFontFamily.js";
import requestInitReads from "./sources/requestInitReads.js";
import strippedBrowser from "./sources/strippedBrowser.js";
import timezone from "./sources/timezone.js";
import touchSupport from "./sources/touchSupport.js";
import userAgent from "./sources/userAgent.js";
import vendor from "./sources/vendor.js";
import vendorGlobals from "./sources/vendorGlobals.js";
import webgl2Limits from "./sources/webgl2Limits.js";
import webglRenderer from "./sources/webglRenderer.js";

const SOURCES = {
  attackGlobals,
  automationMarkers,
  createElementOverride,
  cssTrigonometry,
  deviceMemory,
  eventIsTrusted,
  fontList,
  frameWebdriver,
  getterToStringTrap,
  hardwareConcurrency,
  instanceOverrides,
  intlLocale,
  languages,
  languagesWritable,
  mathRandom,
  mathResults,
  mimeTypePrototypes,
  monochromeDepth,
  nanSignByte,
  navigatorMethodNames,
  nodeProcess,
  oscpu,
  pdfViewerEnabled,
  platform,
  pluginIntegrity,
  pluginPrototypes,
  radioFontFamily,
  requestInitReads,
  strippedBrowser,
  timezone,
  touchSupport,
  userAgent,
  vendor,
  vendorGlobals,
  webgl2Limits,
  webglRenderer,
};
export default async (pause) => {
  let frame;
  const env = {
    pause,
    frame() {
      if (!frame) {
        frame = document.createElement("iframe");
        frame.setAttribute("aria-hidden", "true");
        frame.tabIndex = -1;
        frame.style.cssText =
          "position:absolute;left:-9999px;top:0;width:1px;height:1px;border:0;visibility:hidden";
        (document.body ?? document.documentElement).appendChild(frame);
      }
      try {
        const win = frame.contentWindow;
        if (win?.document?.body) return win;
      } catch {}
      return window;
    },
  };
  const results = {};
  for (const [name, run] of Object.entries(SOURCES)) {
    await pause();
    try {
      const value = await run(env);
      results[name] = value == null ? { s: -1, v: null } : { s: 0, v: value };
    } catch (error) {
      results[name] = {
        e: `${error?.name ?? "Error"}: ${error?.message ?? error}`.slice(
          0,
          200,
        ),
      };
    }
  }
  frame?.remove();
  return results;
};
