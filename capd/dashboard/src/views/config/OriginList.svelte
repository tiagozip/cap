<script>
import { TagInput } from "../../components/ui/index.js";
import { normalizeOrigin } from "./origins.js";

let { values = $bindable(), bad = $bindable({}), id, describedby } = $props();

$effect.pre(() => {
  if (values.some((v) => !v.trim())) values = values.filter((v) => v.trim());
});
</script>

<div class="flex flex-col gap-1.5">
  <TagInput
    id="{id}-0"
    bind:value={values}
    normalize={normalizeOrigin}
    label={(o) => o.replace(/^https:\/\//, "")}
    separators={[",", " ", "\n"]}
    placeholder="example.com"
    aria-label="Allowed websites"
    aria-describedby={describedby ?? `${id}-hint`}
    invalid={Object.keys(bad).length > 0}
    invalidMessage="Enter a website like example.com or *.example.com."
    duplicateMessage="That website is already on the list."
    onchange={() => (bad = {})}
  />
  <p id="{id}-hint" class="text-xs text-pretty text-muted-foreground">*.example.com allows every subdomain. app*.example.com allows app1, app-eu and so on.</p>
</div>
