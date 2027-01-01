<script>
import { Row, Segmented } from "../../components/cap/index.js";
import { me } from "../../lib/me.svelte.js";
import { setTheme, theme } from "../../lib/ui.svelte.js";
import LoginBackground from "../../polish/login/LoginBackground.svelte";
import Block from "../../polish/settings-c/Block.svelte";
import ChartsStyle from "./ChartsStyle.svelte";
import MapStyle from "./MapStyle.svelte";
</script>

<Block title="Appearance">
  {#if !me.person}
    <Row label="Theme">
      <Segmented
        class="self-start @2xl/row:self-auto"
        label="Theme"
        bind:value={() => theme.value, (v) => setTheme(v)}
        options={[
          ["system", "System"],
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
      />
    </Row>
  {/if}
  <ChartsStyle />
  {#if me.admin}
    <MapStyle />
    <LoginBackground />
  {/if}
</Block>
