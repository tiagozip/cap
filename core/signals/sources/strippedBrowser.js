export default () =>
  [
    "AudioBuffer" in window,
    "RTCPeerConnection" in window,
    "IntersectionObserver" in window,
    "ResizeObserver" in window,
    "PointerEvent" in window,
    "geolocation" in navigator,
  ].filter((present) => !present).length >= 3;
