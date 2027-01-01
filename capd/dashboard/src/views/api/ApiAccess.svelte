<script>
import { untrack } from "svelte";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { url } from "../../lib/api.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import ApiKeys from "../settings/ApiKeys.svelte";

let { docs = true } = $props();

const apiUrl = url("server").replace(/\/$/, "");

$effect(() =>
  untrack(() =>
    provideCommands(() => [
      {
        id: "copy-api-url",
        label: "Copy API base URL",
        icon: "copy",
        run: async () => {
          try {
            await writeClipboard(apiUrl);
            toast("API base URL copied");
          } catch {
            toast("Couldn't copy", "error");
          }
        },
      },
    ]),
  ),
);
</script>

<ApiKeys {apiUrl} {docs} />
