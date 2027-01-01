<script>
import { Button } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app } from "../../lib/state.svelte.js";
import KeyFields from "../../views/KeyFields.svelte";
import Cap from "../../views/login/Cap.svelte";

let { project = null } = $props();

let fields = $state(null);
let submitting = $state(false);

$effect(() => {
  if (matchMedia("(hover: hover)").matches && !app.createKeyOpen)
    fields?.focus();
});

const create = async (e) => {
  e.preventDefault();
  if (submitting) return;
  const key = fields.read();
  if (!key) return;
  submitting = true;
  const res = await api("POST", "/keys", {
    ...key.body,
    ...(project && { project: project.id }),
  });
  submitting = false;
  if (!res?.siteKey || !res?.secretKey) {
    fields.fail(res?.error || "Couldn't create the key. Try again.");
    return;
  }
  app.createdKey = { ...res, name: key.name, summary: key.summary };
  app.createKeyOpen = true;
};
</script>

<div class="grid flex-1 place-items-center overflow-clip px-4 py-8 md:pb-16">
  <form class="flex w-full max-w-sm flex-col" novalidate onsubmit={create}>
    <div class="mb-5 self-center" style:--cap="4rem"><Cap /></div>
    <h2 class="line-clamp-2 text-center text-xl font-semibold text-balance wrap-anywhere">{project ? `Add a site key to ${project.name}` : "Create your first site key!"}</h2>
    <div class="mt-7 flex flex-col gap-4">
      <KeyFields bind:this={fields} id="firstKey" />
      <Button variant="primary" type="submit" class="w-full" loading={submitting}>Create site key</Button>
    </div>
  </form>
</div>
