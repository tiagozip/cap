<script>
import { Row, Segmented } from "../../components/cap/index.js";
import { setTheme, theme } from "../../lib/ui.svelte.js";
import LoginBackground from "../../polish/login/LoginBackground.svelte";
import ChartsStyle from "./ChartsStyle.svelte";
import MapStyle from "./MapStyle.svelte";
</script>

<div class="flex flex-col divide-y divide-border">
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
  <ChartsStyle />
  <MapStyle />
  <LoginBackground />
</div>
