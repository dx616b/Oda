# Oda

## One launcher, many ways to make the TV yours

A customizable home screen and ambient screensaver for Samsung Tizen TVs: your photos, music,
weather, and go-to apps, all controlled by remote. Put your own memories on screen, keep music
playing, or pare Home back to the shortcuts you use every day.

- **Your photos, your soundtrack:** show an Immich album in the screensaver while Navidrome or
  Subsonic plays a playlist or random tracks. You can also listen to SomaFM, search Radio Browser,
  play your own streams, or browse music on USB.
- **A fresh background, your way:** choose Bing, NASA APOD, Wikimedia, Wallhaven, Unsplash, or
  Immich. Pick Wallhaven topics, let **Mix** rotate across enabled sources, pin pictures you love,
  and exclude ones you don't want to see again.
- **A cleaner Home:** hide rows you don't use and leave **Quick Picks** for favorite apps, USB drives,
  playlists, and HDMI devices. Arrange up to 23 shortcuts for fast access. Devices show status at a glance,
  can have individual names, and Quick Picks keep independent copies of Home shortcuts.
- **TV resources without root:** see CPU, RAM, and storage on Home, or open Resource details for
  process, network, and temperature readings. The local companion handles these; Vetro can
  optionally add app-aware process attribution.
- **An OLED-conscious screensaver:** photos pan or zoom while the clock drifts independently,
  alongside captions, weather, and music. The optional **Keep TV screen saver away** workaround
  was confirmed on one Samsung S90H ([details](docs/oled-screensaver.md)); results may vary by model.
- **Screen off, sound on:** after the screensaver fades to black, Vetro and either the Oda Shard or
  existing Arn0+ Shard can turn off the panel while music continues. Oda tries its own Shard first,
  then falls back to Arn0+'s; the active Shard needs Vetro's root `exec` permission.

| Apps + Quick picks | Apps + Consoles |
| --- | --- |
| ![Home with Apps and Quick picks](docs/preview.png) | ![Home with Apps and Consoles](docs/preview-consoles.png) |

| Settings | Music providers |
| --- | --- |
| ![Settings](docs/preview-settings.png) | ![Music providers](docs/preview-music.png) |

| Image providers | Screen saver |
| --- | --- |
| ![Image providers](docs/preview-live.png) | ![Screen saver](docs/preview-screensaver.png) |

*Desktop-preview captures at 1920×1080; device stats, installed apps, HDMI inputs, and weather are mock data.*

> [!WARNING]
> **Oda is under active development.** Features and settings, including the optional companion
> service and Vetro Shard, can change between releases. If something doesn't work, feel free to
> [open an issue](https://github.com/dx616b/Oda/issues/new) or ask in the community [Discord](https://discord.gg/qvBjXkKDb6).

To use Oda as the TV Home button, use Vetro; see [docs/setup-tv.md](docs/setup-tv.md).

## Community & support

Join the **[community Discord](https://discord.gg/qvBjXkKDb6)** for help, discussion, and test-build feedback.
Create a post in **#support** with your TV model, Tizen version, Oda version, and installation method.
Remove passwords, tokens, API keys, and private links from logs and screenshots before sharing.

Confirmed bugs and feature requests are tracked in [GitHub Issues](https://github.com/dx616b/Oda/issues).

Oda is community-maintained. Ideas, reproducible bug reports, hardware testing, and pull requests are welcome.

## Install on a TV

### Apps2Samsung catalog (planned)

The Oda catalog listing is being prepared. Until it is available, install the `.wgt` manually using
Apps2Samsung → **Custom WGT**. The listing will be added to the
[community packages](https://github.com/Apps2Samsung/tizen-community-packages) catalog.

Optional: use [Vetro](https://github.com/andrearicci93/vetro) so the Home button opens this launcher. This is the only supported way to remap Home.
Setup and recovery notes: [docs/setup-tv.md](docs/setup-tv.md).

### Manual `.wgt` (updates / offline)

1. Download the latest **[release `.wgt`](https://github.com/dx616b/Oda/releases/latest)**
2. Apps2Samsung → **Custom WGT** (signs on install)

Already using Arn0+? See the [migration guide](docs/migrate-from-arn0plus.md). Keep Arn0+ installed until Oda has imported and verified your setup.

## Navigate the launcher

Use the TV remote; the on-screen hints show the available actions.

- **Home:** arrows move focus; **OK** opens the focused tile. Hold **▲** anywhere on Home to open Settings; tap it for normal navigation. Use **All apps** to browse installed apps.
- **Quick picks:** hold **OK** to pick up a shortcut, use **◀/▶** to move it, then **OK** to place it or **Back** to cancel. Press **▼** to remove it; **▲** opens options for console shortcuts.
- **Settings:** **OK/▶** opens a row; **◀/Back** returns.
- **All apps:** **OK** launches an app; hold **OK** to add it to Home.
- **Screen saver:** **◀/▶** changes the photo, **▲/▼** changes music, **OK** pauses or resumes, and **Back** exits. Hold **OK** for **Pictures** and **Music** submenus. Directional keys act immediately; holding them no longer opens menus.

### Guided tour

The first launch after installing or updating asks "Take a quick tour?" once. If you say yes, a short interactive tour follows: you move around, hold **▲** for Settings, change a setting, rearrange a tile, add an app and a Quick pick, pick music and a background, and preview the screen saver. Each step completes when you actually do it. Press **Back** on Home to skip a step; hold **Left** for tour options to skip or end the tour. Replay it from **Settings → How Oda works → Start guided tour**. Steps change real settings, since you make the changes yourself (for example, choosing Quick picks as the lower shelf), and nothing is undone afterwards. When a step starts from Home and you are still somewhere else, the tour first asks you to go back.

## Configure on the TV

Open **Settings** by holding **▲** on Home. It’s one scrollable list; **How Oda works** is the first row.

| Group | Settings |
| --- | --- |
| **Home & Appearance** | Top Home layout, Apps row, shelf labels, lower shelf, Quick picks, Consoles, Clock, Weather, Appearance |
| **Background & Screen saver** | Background, Screen saver, saved pins; Restore bundled photos and Excluded Live photos when available |
| **Music & Radio** | Music settings: Radio, custom streams, Navidrome / Subsonic, playback, volume |
| **System** | Resource details, Vetro integration, Navigation sound, TV Settings, Samsung Home |
| **Advanced** | Refresh app list, Import Arn0+ setup, Delete migration backup, Lab, reset settings |

Settings open directly from the list. **Top Home layout** reorders Clock and Weather and controls visibility for Clock, Weather, Music, and Resource usage. **Background** holds wallpaper and Live-source options.

Vetro is optional, and is the only supported way to remap the TV's Home button. Oda and the OLED workaround do not need Vetro or root.

### Optional Vetro screen-off

Oda includes a companion service for local CPU metrics and communication with Vetro. Manage Vetro
centrally at **Settings → System → Vetro integration**: enable it, set the port, and run the
end-to-end screen-off test there. Screen-off and Vetro-backed app rankings remain separate, opt-in
features; core resource readings and the normal black screensaver work without Vetro. Vetro app
rankings do not require a Shard.

Oda prefers its own Shard, but recognizes the existing Arn0+ Shard (`arn0`) as a fallback. If that
Shard is already installed and enabled, no extra plugin is needed. Otherwise install the Oda Shard
from **Shards → Library** (search for **Oda**) or manually:

1. Download `oda-*.vplugin` from the [latest Oda release](https://github.com/dx616b/Oda/releases/latest).
2. In Vetro, use **Developer mode → Install from file**, select the downloaded plugin, then enable
   **Oda** under **Shards** and allow its `exec` permission.
3. In Oda, open **Settings → System → Vetro integration**, switch Vetro **On**, set **Port** if
   needed, and run the end-to-end Test. It turns off the panel; press any remote button to wake it.
4. Open **Settings → Screen saver** and set **Screen off → On**. This per-feature switch is only
   available while Vetro and either supported Shard are connected.

Screen-off has been tested on a Samsung TV running Tizen 9.0, firmware `T-PTMLDDEUC-0090`
(ARMv7, kernel 5.4). Other TV models and firmware are unverified. If it works or fails for you,
please [open an issue](https://github.com/dx616b/Oda/issues) with your TV model, Tizen/firmware
version, Vetro version, and what happened; that feedback helps us support more devices. See the
[screen-off notes](docs/screen-off.md) for details and troubleshooting.

### Radio

Music settings offer **Radio Browser** (popular stations, name search, countries, and multi-select genres & tags),
**SomaFM**, and **Your list** for custom streams. Save favourites or pin stations to Quick picks.
Radio Browser lists HTTPS MP3/AAC streams in pages of 50; **⚠** marks a recent local playback
failure and clears after successful playback. Stations remain selectable for retry.

SomaFM channels can show the current song and artist on Home and the screensaver. Other
stations fall back to their station name when song information is unavailable. See
[Radio](docs/radio.md) for compatibility, caching, and migration details.

### Quick picks and consoles

Set **Lower shelf** to **Quick picks** in Settings, then choose **Quick picks → Add shortcut**. Pin apps, consoles, music (radio, SomaFM, Navidrome random tracks or a playlist), wallpaper, Live sources including **Mix**, or system shortcuts. Choosing a **Mix** shortcut turns on Bing, NASA APOD and Wallhaven if fewer than two sources are on. The shelf holds up to 23 entries. Hold **OK** to move one, press **▼** to remove it, or **▲** for console options.

The shortcut picker stays open when a category is empty or fails to load, and after adding a shortcut, so you can continue choosing. **◀** returns to the parent menu; **Back** closes the picker. Empty USB lists show a message without dropping you back to Home.

Manage consoles at **Settings → Home & Appearance → Consoles**; **OK** opens options and holding **OK** reorders. Guide: **Settings → How Oda works**.

Optional build-time seed: copy `src/js/config.local.example.js` → `src/js/config.local.js`
(not committed). Most users can ignore this and use Settings on the TV.

### Support diagnostics

**Settings → Advanced → Lab** includes the API/platform inventory, rendering environment/CSS
checks, and on-demand render benchmarks in normal release WGTs. Nothing runs automatically;
benchmarks briefly draw a test scene and write their results to the Lab log. Run only the check
requested for troubleshooting. Logs can include TV model, firmware, and browser details—review
before sharing. Screen-off is opt-in and uses the Oda or compatible Arn0+ Vetro Shard described above.

The **Dev logs** Vetro Shard is available as `dev-logs-<version>.vplugin` in the
[latest release](https://github.com/dx616b/Oda/releases/latest). Install it in Vetro using
**Developer mode → Install from a file**, then enable it under **Shards**. It requires Vetro's
`exec` permission and only collects logs when you explicitly prepare an export. Review the archive
before sharing; it can contain device and app logs.

Moving to Oda? Follow the [migration guide](docs/migrate-to-oda.md), and keep Arn0+ installed until Oda is verified.

## Develop

Needs Node.js 20+.

```sh
git clone https://github.com/dx616b/Oda.git
cd Oda
npm run preview        # http://localhost:8080
npm run build          # release .wgt (no local config / no devLogUrl)
npm run build:local    # sideload .wgt with config.local.js + Lab → PC logs
npm run devlog         # receive those logs on this machine (:8099)
npm install            # once: dev tools (ESLint)
npm run check          # lint + unit tests (same as CI)
```

`build:local` sets `devLogUrl` to the Windows LAN IP when built from WSL. Run
`npm run devlog` on **Windows** (firewall allow Node on :8099). Override with
`DEV_LOG_HOST` if needed. Arrow keys + Enter; Esc = Back.

Every push to `main` builds a WGT. Normal versions also update the rolling prerelease;
RC versions wait for an explicit tag. Tags such as `v0.9.14-rc.1` publish an opt-in prerelease
without replacing stable; normal `v*` tags publish stable versioned WGTs.

## Contributors

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="25%"><a href="https://github.com/Antierror93"><img src="https://avatars.githubusercontent.com/u/362100033?v=4&size=80" width="80px" height="80px" alt="Antierror93"/><br /><sub><b>Antierror93</b></sub></a><br /><a href="https://github.com/dx616b/arn0plus/issues/51" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="25%"><a href="https://github.com/bd4"><img src="https://avatars.githubusercontent.com/u/825586?v=4&size=80" width="80px" height="80px" alt="bd4"/><br /><sub><b>bd4</b></sub></a><br /><a href="https://github.com/dx616b/arn0plus/pull/47" title="Code">💻</a> <a href="https://github.com/dx616b/arn0plus/issues/45" title="Bug reports">🐛</a> <a href="https://github.com/dx616b/arn0plus/issues/123" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="25%"><a href="https://github.com/simonthetall"><img src="https://avatars.githubusercontent.com/u/72053092?v=4&size=80" width="80px" height="80px" alt="simonthetall"/><br /><sub><b>simonthetall</b></sub></a><br /><a href="https://github.com/dx616b/arn0plus/pull/130" title="Code">💻</a> <a href="https://github.com/dx616b/arn0plus/issues/117" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="25%"><a href="https://github.com/Termyne"><img src="https://avatars.githubusercontent.com/u/84651591?v=4&size=80" width="80px" height="80px" alt="Termyne"/><br /><sub><b>Termyne</b></sub></a><br /><a href="https://github.com/dx616b/arn0plus/issues/67" title="Tests">⚠️</a> <a href="https://github.com/dx616b/arn0plus/issues/96" title="Tests">⚠️</a> <a href="https://github.com/dx616b/arn0plus/issues/67" title="Bug reports">🐛</a> <a href="https://github.com/dx616b/arn0plus/issues/96" title="Bug reports">🐛</a></td>
    </tr>
  </tbody>
  <tfoot>
    <tr>
      <td align="center" size="13px" colspan="4">
        <img src="https://raw.githubusercontent.com/all-contributors/cli/1b8533af435da9854653492b1327a23a4dbd0a10/assets/logo-small.svg" alt="All Contributors logo: a purple laurel wreath around a star" />
        <a href="https://all-contributors.js.org/docs/en/bot/usage">Add your contributions</a>
      </td>
    </tr>
  </tfoot>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

## Thanks

See [CONTRIBUTORS.md](CONTRIBUTORS.md) for how code, testing and bug-report contributions are credited.

- [NelsonEU](https://github.com/NelsonEU) — thanks for creating the original Arn0 TV launcher that inspired this project.
- [PatrickSt1991](https://github.com/PatrickSt1991) / [Apps2Samsung](https://apps2samsung.com/) — install & catalog
- [andrearicci93](https://github.com/andrearicci93) / [Vetro](https://github.com/andrearicci93/vetro) — Home remapping
- [SomaFM](https://somafm.com/) — listener radio streams (credited in-app)

MIT — see [LICENSE](LICENSE). Not affiliated with Samsung, Immich, Navidrome, SomaFM, Apps2Samsung, or Vetro.
