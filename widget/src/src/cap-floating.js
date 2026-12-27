(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const spent = new WeakMap();

  const reducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const showWidget = (element, capWidget) => {
    const offset =
      parseInt(element.getAttribute("data-cap-floating-offset"), 10) || 8;
    const position =
      element.getAttribute("data-cap-floating-position") || "top";

    Object.assign(capWidget.style, {
      display: "block",
      position: "absolute",
      zIndex: "99999",
      opacity: "0",
      transform: "scale(0.98)",
      marginTop: "-4px",
      boxShadow: "rgba(0, 0, 0, 0.05) 0px 6px 24px 0px",
      borderRadius: "14px",
      transition: reducedMotion()
        ? "none"
        : "opacity 0.15s, margin-top 0.2s, transform 0.2s",
    });

    setTimeout(() => {
      capWidget.style.transform = "scale(1)";
      capWidget.style.opacity = "1";
      capWidget.style.marginTop = "0";
    }, 5);

    const triggerRect = element.getBoundingClientRect();
    const origin = document.createElement("div");
    origin.style.cssText = "all:initial;position:absolute;left:0;top:0";
    capWidget.before(origin);
    const containerRect = origin.getBoundingClientRect();
    origin.remove();

    const centeredLeft =
      triggerRect.left + (triggerRect.width - capWidget.offsetWidth) / 2;
    const clampedLeft = Math.max(
      2,
      Math.min(centeredLeft, window.innerWidth - capWidget.offsetWidth),
    );
    capWidget.style.left = `${clampedLeft - containerRect.left}px`;

    if (position === "top") {
      const idealTop = triggerRect.top - capWidget.offsetHeight - offset;
      const clampedTop = Math.max(0, idealTop);
      capWidget.style.top = `${clampedTop - containerRect.top}px`;
    } else {
      const idealTop = triggerRect.bottom + offset;
      const clampedTop = Math.min(
        idealTop,
        window.innerHeight - capWidget.offsetHeight,
      );
      capWidget.style.top = `${clampedTop - containerRect.top}px`;
    }

    return capWidget.solve();
  };

  const hideWidget = (element, capWidget) => {
    setTimeout(() => {
      if (document.activeElement === capWidget)
        element.focus({ preventScroll: true });
      capWidget.style.transform = "scale(0.98)";
      capWidget.style.opacity = "0";
      capWidget.style.marginTop = "-4px";
    }, 500);

    setTimeout(() => {
      capWidget.style.display = "none";
    }, 700);
  };

  const setupElement = (element) => {
    const capWidgetSelector = element.getAttribute("data-cap-floating");
    if (!capWidgetSelector) return;

    const capWidget = document.querySelector(capWidgetSelector);
    if (!capWidget) {
      throw new Error(
        `[cap floating] "${capWidgetSelector}" doesn't exist or isn't a Cap widget`,
      );
    }

    capWidget.style.display = "none";
    let bypass = false;
    let waiting = false;

    element.addEventListener(
      "click",
      (e) => {
        if (bypass) {
          bypass = false;
          return;
        }

        e.stopImmediatePropagation();
        e.preventDefault();

        if (
          !waiting &&
          capWidget.token &&
          spent.get(capWidget) === capWidget.token
        )
          capWidget.reset();
        const solving = showWidget(element, capWidget);
        if (waiting) {
          solving.catch(() => {});
          return;
        }
        waiting = true;

        let solved = false;
        const proceed = (token) => {
          if (solved) return;
          solved = true;
          capWidget.removeEventListener("solve", onSolve);
          element.setAttribute("data-cap-token", token);
          element.setAttribute("data-cap-progress", "done");

          setTimeout(() => {
            waiting = false;
            spent.set(capWidget, token);
            bypass = true;
            element.click();
          }, 500);

          hideWidget(element, capWidget);
        };
        const onSolve = ({ detail }) => proceed(detail.token);

        capWidget.addEventListener("solve", onSolve);
        solving.then(
          ({ token }) => proceed(token),
          () => {},
        );
      },
      true,
    );
  };

  const init = (root) => {
    setupElement(root);
    root.querySelectorAll("[data-cap-floating]").forEach(setupElement);
  };

  const start = () => {
    init(document.body);

    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) init(node);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  };

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
