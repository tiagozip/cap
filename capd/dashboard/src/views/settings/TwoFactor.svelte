<script>
import { Button, Switch } from "../../components/cap/index.js";
import { me } from "../../lib/me.svelte.js";
import AccountRow from "./AccountRow.svelte";
import SecuritySwitch from "./SecuritySwitch.svelte";
import TwoFactorDialog from "./TwoFactorDialog.svelte";

let dialog = $state(null);
let waiting = $state("");
const factor = $derived(me.twoFactor ?? {});
const left = $derived(factor.codesLeft ?? 0);
const person = $derived(me.person);
</script>

{#snippet codes()}<span class={left < 3 ? "text-destructive" : ""}>{left === 0 ? "None left" : `${left} left`}</span>{/snippet}

<AccountRow icon={person && "phone"} label={person ? "Authenticator app" : "Two-factor codes"}>
  <Switch label={person ? "Two-factor codes from an authenticator app" : "Two-factor codes"} disabled={!!waiting} bind:checked={() => !!factor.app, (on) => dialog.start(on ? "setup" : "off")} />
</AccountRow>

{#if person && (factor.email || person.canChangeEmail)}
  <AccountRow icon="mail" label="Email">
    <Switch label="Two-factor codes by email" disabled={!!waiting} bind:checked={() => !!factor.email, (on) => dialog.start(on ? "email" : "email-off")} />
  </AccountRow>
{/if}

{#if factor.on}
  {#if person?.passkeysEnabled && person.passkeys.length}
    <SecuritySwitch icon="fingerprint" label="Ask after a passkey too" field="codeAlways" />
  {/if}
  <AccountRow icon={person && "key"} label="Recovery codes" detail={codes}>
    <Button size="sm" loading={waiting === "codes"} progress="Sending a code" onclick={() => dialog.start("codes")}>Make new codes</Button>
  </AccountRow>
{/if}

<TwoFactorDialog bind:this={dialog} bind:waiting />
