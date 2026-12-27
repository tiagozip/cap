<script>
import {
  Row,
  Segmented,
  Switch,
  Textarea,
} from "../../components/cap/index.js";
import { badDomain } from "../config/form.js";

let { email = $bindable() } = $props();

const badAllow = $derived(badDomain(email.allow));
const badBlock = $derived(badDomain(email.block));
</script>

<div class="divide-y divide-border">
    <Row label="Remember used mailboxes for">
      <Segmented
        size="sm"
        label="Remember used mailboxes for"
        options={[
          ["24h", "24 hours"],
          ["7d", "7 days"],
          ["30d", "30 days"],
        ]}
        bind:value={email.aliasWindow}
      />
    </Row>
    <Row label="Also check logins" for="emailOnLogin">
      <Switch id="emailOnLogin" label="Also check logins" bind:checked={email.onLogin} />
    </Row>
  </div>
  <div class="@container/foot"><div class="grid gap-x-8 gap-y-5 py-5 @xl/foot:grid-cols-2">
    <div class="flex min-w-0 flex-col gap-1.5">
      <label for="emailAllow" class="text-sm font-medium">Always allow these domains</label>
      <Textarea
        id="emailAllow"
        rows="3"
        class="min-h-20 text-sm"
        spellcheck="false"
        autocomplete="off"
        placeholder="For example acme.com"
        invalid={!!badAllow}
        aria-describedby="emailAllowHint"
        bind:value={email.allow}
      />
      {#if badAllow}<span id="emailAllowHint" class="text-xs text-destructive">{badAllow} isn't a domain.</span>{/if}
    </div>
    <div class="flex min-w-0 flex-col gap-1.5">
      <label for="emailBlock" class="text-sm font-medium">Treat these domains as temporary</label>
      <Textarea
        id="emailBlock"
        rows="3"
        class="min-h-20 text-sm"
        spellcheck="false"
        autocomplete="off"
        placeholder="For example rotating-temp.net"
        invalid={!!badBlock}
        aria-describedby="emailBlockHint"
        bind:value={email.block}
      />
      {#if badBlock}<span id="emailBlockHint" class="text-xs text-destructive">{badBlock} isn't a domain.</span>{/if}
    </div>
  </div></div>
