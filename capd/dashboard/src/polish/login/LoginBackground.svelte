<script>
import { flagBackdrop } from "../../../../src/flags.js";
import {
  Button,
  Icon,
  Row,
  Select,
  toast,
} from "../../components/cap/index.js";
import { api, url } from "../../lib/api.js";
import { confirm } from "../../lib/ui.svelte.js";
import FlagSelect from "../flags/FlagSelect.svelte";
import { inkForColor } from "./ink.js";
import MiniLogin from "./MiniLogin.svelte";
import { prepareImage } from "./prepareImage.js";

const HEX = /^#[0-9a-f]{6}$/i;

const normalize = (value) => {
  const hex = value.trim().toLowerCase().replace(/^#?/, "#");
  return /^#[0-9a-f]{3}$/.test(hex)
    ? `#${[...hex.slice(1)].map((c) => c + c).join("")}`
    : hex;
};

let settings = $state({
  mode: "default",
  color: null,
  flag: null,
  image: null,
});
let Picker = $state.raw(null);
const loadPicker = () => import("../flags/FlagDialog.svelte");
let selected = $state("default");
let colorDraft = $state("#16324f");
let localSrc = $state(null);
let uploading = $state(false);
let dragging = $state(false);
let picker = $state(null);
let touched = $state(false);
let dims = $state(null);
let colorInvalid = $state(false);
let focus = $state([50, 50]);
let aiming = $state(false);
let focusTimer;
let removing = $state(false);

const imageSrc = $derived(
  localSrc ??
    (settings.image
      ? url(`login-background?v=${encodeURIComponent(settings.image.etag)}`)
      : null),
);
const shown = $derived(
  selected === "flag"
    ? "flag"
    : selected === "image" && settings.image
      ? "image"
      : selected === "color" && HEX.test(normalize(colorDraft))
        ? "color"
        : selected === "image"
          ? "empty"
          : "default",
);

const previewInk = $derived(
  shown === "color" ? inkForColor(normalize(colorDraft)) : null,
);

const apply = (next) => {
  settings = {
    mode: next.mode,
    color: next.color ?? null,
    flag: next.flag ?? null,
    image: next.image ?? null,
  };
  selected = settings.mode;
  if (settings.color) colorDraft = settings.color;
  if (!aiming) focus = settings.image?.focus ?? [50, 50];
};

const clamp = (n) => Math.min(100, Math.max(0, Math.round(n)));

const pointAt = (e) => {
  const box = e.currentTarget.getBoundingClientRect();
  return [
    clamp(((e.clientX - box.left) / box.width) * 100),
    clamp(((e.clientY - box.top) / box.height) * 100),
  ];
};

const measure = (img) => {
  dims = [img.naturalWidth, img.naturalHeight];
};

const saveFocus = async () => {
  clearTimeout(focusTimer);
  const saved = settings.image?.focus ?? [50, 50];
  if (saved[0] === focus[0] && saved[1] === focus[1]) return;
  const res = await api("PUT", "/settings/login-background", {
    mode: "image",
    focus: $state.snapshot(focus),
  });
  if (!res?.success) {
    toast.error(res?.error || "Couldn't save the focus point");
    focus = saved;
    return;
  }
  apply(res);
};

const nudge = (e) => {
  const step = e.shiftKey ? 10 : 2;
  const move = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }[e.key];
  if (!move) return;
  e.preventDefault();
  focus = [clamp(focus[0] + move[0]), clamp(focus[1] + move[1])];
  clearTimeout(focusTimer);
  focusTimer = setTimeout(saveFocus, 500);
};

api("GET", "/settings/login-background").then((res) => {
  if (res?.mode) apply(res);
});

const put = async (body) => {
  const res = await api("PUT", "/settings/login-background", body);
  if (!res?.success) {
    toast.error(res?.error || "Couldn't save the sign-in background");
    selected = settings.mode;
    return false;
  }
  apply(res);
  return true;
};

const changeMode = async (mode) => {
  touched = true;
  const before = {
    mode: settings.mode,
    color: settings.color,
    flag: settings.flag,
  };
  if (mode === "image" && !settings.image) return;
  const ok = await put(
    mode === "color"
      ? { mode, color: normalize(colorDraft) }
      : mode === "flag"
        ? { mode, flag: settings.flag ?? "rainbow" }
        : { mode },
  );
  if (!ok) return;
  toast.success("Sign-in background updated", {
    action: {
      label: "Undo",
      run: () =>
        put(
          before.mode === "color"
            ? { mode: "color", color: before.color }
            : before.mode === "flag"
              ? { mode: "flag", flag: before.flag }
              : { mode: before.mode },
        ),
    },
  });
};

const saveFlag = async (flag) => {
  touched = true;
  const before = settings.flag;
  if (flag === before || !(await put({ mode: "flag", flag }))) return;
  toast.success("Sign-in flag updated", {
    action: {
      label: "Undo",
      run: () => before && put({ mode: "flag", flag: before }),
    },
  });
};

const saveColor = async () => {
  const color = normalize(colorDraft);
  colorInvalid = !HEX.test(color);
  if (colorInvalid) return;
  colorDraft = color;
  if (color === settings.color) return;
  const before = settings.color;
  if (!(await put({ mode: "color", color }))) return;
  toast.success("Color saved", {
    action: {
      label: "Undo",
      run: () => before && put({ mode: "color", color: before }),
    },
  });
};

const upload = async (file) => {
  if (!file || uploading || removing) return;
  uploading = true;
  touched = true;
  const prepared = await prepareImage(file);
  if (prepared.error) {
    uploading = false;
    toast.error(prepared.error);
    return;
  }
  const data = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => resolve("");
    reader.readAsDataURL(prepared.blob);
  });
  const res = data
    ? await api("PUT", "/settings/login-background/image", { data })
    : { error: "That file couldn't be read." };
  uploading = false;
  if (!res?.success) {
    toast.error(res?.error || "Couldn't upload the image");
    return;
  }
  if (localSrc) URL.revokeObjectURL(localSrc);
  localSrc = URL.createObjectURL(prepared.blob);
  apply(res);
  toast.success("Image uploaded");
};

const remove = async () => {
  const ok = await confirm({
    title: "Remove the sign-in image?",
    message: "To use it again you have to upload it again.",
    confirmText: "Remove image",
    danger: true,
  });
  if (!ok || removing) return;
  removing = true;
  const res = await api(
    "DELETE",
    `/settings/login-background/image?etag=${encodeURIComponent(settings.image?.etag ?? "")}`,
  );
  removing = false;
  if (!res?.success) {
    toast.error(res?.error || "Couldn't remove the image");
    return;
  }
  if (localSrc) URL.revokeObjectURL(localSrc);
  localSrc = null;
  settings = {
    ...settings,
    image: null,
    mode: settings.mode === "image" ? "default" : settings.mode,
  };
  selected = settings.mode;
  toast.success("Image removed");
};

$effect(() => {
  if (selected !== "image") return;
  const paste = (e) => {
    if (e.target.closest?.("input, textarea, [contenteditable]")) return;
    const file = [...(e.clipboardData?.files ?? [])].find((f) =>
      f.type.startsWith("image/"),
    );
    if (!file) return;
    e.preventDefault();
    upload(file);
  };
  addEventListener("paste", paste);
  return () => removeEventListener("paste", paste);
});

const drop = (e) => {
  e.preventDefault();
  dragging = false;
  upload(e.dataTransfer?.files?.[0]);
};
</script>

{#snippet hung(flag, vw, vh)}
  <div class="layer absolute inset-0" style:background={flagBackdrop(flag)}></div>
  <MiniLogin {vw} {vh} solid card />
{/snippet}

{#snippet backdrop(vw, vh)}
  {#if shown === "image" && imageSrc}
    {#key imageSrc}
      <img class="layer absolute inset-0 size-full object-cover" style:object-position="{focus[0]}% {focus[1]}%" src={imageSrc} alt="" draggable="false" onload={(e) => vw === 1440 && measure(e.currentTarget)} />
    {/key}
    <div class="scrim absolute inset-0"></div>
  {:else if shown === "color"}
    <div class="layer absolute inset-0" style:background-color={normalize(colorDraft)}></div>
  {/if}
  {#if shown === "flag"}
    {@render hung(settings.flag ?? "rainbow", vw, vh)}
  {:else if shown !== "empty"}
    <MiniLogin {vw} {vh} ink={previewInk} solid={shown === "image"} card={shown !== "default"} />
  {/if}
{/snippet}

<Row label="Sign-in background" for="login-bg-mode" inline>
  <Select
    id="login-bg-mode"
    class="w-36"
    options={[
      ["default", "Default"],
      ["color", "Color"],
      ["image", "Image"],
      ["flag", "Pride flag"],
    ]}
    bind:value={() => selected, (mode) => {
      selected = mode;
      changeMode(mode);
    }}
  />
  {#snippet below()}
  <div class="flex w-full flex-wrap items-start justify-end gap-3 pb-2">
    {#if selected !== "default"}
    <div class="flex min-w-0 flex-col items-end gap-2">
      {#if selected === "flag"}
        <FlagSelect
          label="Sign-in flag"
          value={settings.flag ?? "rainbow"}
          onready={loadPicker}
          onopen={async () => (Picker = (await loadPicker()).default)}
        />
      {:else if selected === "color"}
        <div class="flex items-center gap-2">
          <label class="swatch relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-lg outline outline-1 -outline-offset-1 outline-foreground/15 focus-within:ring-2 focus-within:ring-ring/50" style:background-color={HEX.test(normalize(colorDraft)) ? normalize(colorDraft) : "transparent"}>
            <span class="sr-only">Pick a color</span>
            <input class="absolute inset-0 size-full cursor-pointer opacity-0" type="color" bind:value={colorDraft} onchange={saveColor} />
          </label>
          <input
            class="h-9 w-28 rounded-lg border border-input bg-transparent px-3 text-sm tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30"
            aria-label="Hex color"
            spellcheck="false"
            autocomplete="off"
            maxlength="7"
            bind:value={colorDraft}
            aria-invalid={colorInvalid ? "true" : undefined}
            aria-describedby={colorInvalid ? "login-bg-color-error" : undefined}
            oninput={() => (colorInvalid = false)}
            onchange={saveColor}
            onkeydown={(e) => e.key === "Enter" && saveColor()}
          />
        </div>
        {#if colorInvalid}
          <p id="login-bg-color-error" class="text-sm text-destructive">Use a hex color like #1d3b5a.</p>
        {/if}
      {:else if selected === "image"}
        <div class="flex flex-wrap items-center justify-end gap-2">
          <Button onclick={() => picker?.click()} aria-busy={uploading || undefined}>
            {settings.image ? "Replace image" : "Upload image"}
          </Button>
          {#if settings.image}
            <Button variant="danger-ghost" loading={removing} onclick={remove}>Remove</Button>
          {/if}
        </div>
        {#if settings.image}
          <span id="login-bg-focus-help" class="sr-only">On the focus point, arrow keys move it.</span>
          {#if dims && dims[0] < 1600}
            <p class="text-sm text-pretty text-muted-foreground tabular-nums">It is only {dims[0]} pixels wide, so it may look soft on large screens.</p>
          {/if}
        {/if}
      {/if}
    </div>
    {/if}
    <div class="sizes flex items-start gap-2">
      <div
        role="presentation"
        class:touched
        class:dragging
        class:focusable={shown === "image"}
        class:aiming
        class="preview relative aspect-[16/10] min-w-0 flex-[1.6_1_0] overflow-hidden rounded-lg bg-sidebar outline outline-1 -outline-offset-1 outline-foreground/10 [container-type:inline-size]"
        ondragover={(e) => {
          if (!e.dataTransfer?.types.includes("Files")) return;
          e.preventDefault();
          dragging = true;
        }}
        ondragleave={() => (dragging = false)}
        ondrop={drop}
        onpointerdown={(e) => {
          if (shown !== "image" || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          aiming = true;
          focus = pointAt(e);
        }}
        onpointermove={(e) => aiming && (focus = pointAt(e))}
        onpointerup={() => {
          if (!aiming) return;
          aiming = false;
          saveFocus();
        }}
        onpointercancel={() => (aiming = false)}
      >
        {@render backdrop(1440, 900)}
        {#if shown === "empty"}
          <button
            type="button"
            class="absolute inset-0 grid place-items-center rounded-[inherit] text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset [@media(hover:hover)]:hover:text-foreground"
            onclick={() => picker?.click()}
          >
            <span class="flex flex-col items-center gap-1 px-3 text-center text-xs text-balance">
              <Icon name="plus" size={16} />
              Drop, paste or browse an image
            </span>
          </button>
        {:else if shown === "image"}
          <button
            type="button"
            class="focus-dot absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full outline-none"
            class:aiming
            style:left="{focus[0]}%"
            style:top="{focus[1]}%"
            aria-label="Focus point, {focus[0]}% across and {focus[1]}% down"
            aria-describedby="login-bg-focus-help"
            onkeydown={nudge}
          ></button>
        {/if}
      </div>
      <div class="preview relative aspect-[390/844] min-w-0 flex-[0.462_1_0] overflow-hidden rounded-lg bg-sidebar outline outline-1 -outline-offset-1 outline-foreground/10 [container-type:inline-size]" class:touched aria-hidden="true">
        {#if shown !== "empty"}
          {@render backdrop(390, 844)}
        {/if}
      </div>
    </div>

  </div>
  <input
    bind:this={picker}
    class="hidden"
    type="file"
    accept="image/*"
    onchange={(e) => {
      upload(e.currentTarget.files?.[0]);
      e.currentTarget.value = "";
    }}
  />
  {/snippet}
</Row>

{#if Picker}
  <Picker title="Sign-in flag" value={settings.flag} onpick={saveFlag} onclose={() => (Picker = null)}>
    {#snippet preview(id)}
      <div class="mx-auto flex max-w-80 items-stretch gap-2">
        <div class="relative aspect-[16/10] flex-[1.6_1_0] overflow-hidden rounded-lg [container-type:inline-size]">{@render hung(id, 1440, 900)}</div>
        <div class="relative aspect-[390/844] flex-[0.462_1_0] overflow-hidden rounded-lg [container-type:inline-size]">{@render hung(id, 390, 844)}</div>
      </div>
    {/snippet}
  </Picker>
{/if}

<style>
  .sizes {
    width: 15rem;
  }

  .scrim {
    background: radial-gradient(
      ellipse 60% 70% at 50% 46%,
      color-mix(in oklab, var(--sidebar) 60%, transparent),
      color-mix(in oklab, var(--sidebar) 16%, transparent)
    );
  }

  .preview.focusable {
    cursor: crosshair;
    touch-action: none;
  }

  .focus-dot {
    background: rgb(255 255 255 / 0.25);
    box-shadow:
      0 0 0 2px #fff,
      0 0 0 3px rgb(0 0 0 / 0.35),
      0 1px 4px rgb(0 0 0 / 0.4);
  }

  .focus-dot:focus-visible {
    box-shadow:
      0 0 0 2px #fff,
      0 0 0 5px var(--ring);
  }

  .preview.aiming :global(.mini) {
    opacity: 0.2;
  }

  .preview.dragging {
    outline-color: var(--ring);
  }

  @media (prefers-reduced-motion: no-preference) {
    .touched .layer {
      animation: layer-in 260ms var(--ease-out) both;
    }

    .preview {
      transition: outline-color 150ms ease-out;
    }

    .focus-dot {
      transition: scale 160ms var(--ease-out);
    }

    .preview :global(.mini) {
      transition: opacity 200ms ease-out;
    }

    .focus-dot.aiming {
      scale: 1.25;
    }
  }

  @keyframes layer-in {
    from {
      opacity: 0;
    }
  }
</style>
