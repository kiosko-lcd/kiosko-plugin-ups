# kiosko-plugin-ups

Your **UPS** on the panel, from **NUT** (Network UPS Tools) or **apcupsd**, on this computer or another: on mains or on battery, its charge and how long it would last, the load in watts over the last hour, and **an alert over every screen when the power goes**, when the battery runs low and when the power is back.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![On battery, in Spanish](docs/status-cut.png) ![The load over the last hour](docs/power.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-ups`, then restart Kiosko. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-ups
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

## Your UPS

The plugin does not talk to the UPS itself: it asks the program that already does, the one that shuts your computers down when the battery runs out. Most homelabs have one of the two:

- **NUT** (`upsd`, port 3493): Linux, NAS (Synology, QNAP, TrueNAS, Unraid, OpenMediaVault), Home Assistant's NUT add-on, pfSense and OPNsense, Proxmox.
- **apcupsd** (port 3551): APC UPSs, on Linux, macOS and Windows.

The UPS is set once in **Settings → Data sources → UPS**, and both widgets read it from there. Each UPS you have is a **profile** of that source (**+ Profile**: "Rack", "Office"…), and each widget picks one in its inspector.

| Option | |
|---|---|
| Read from | NUT (default) or apcupsd. |
| Server | The computer the UPS is plugged into, where upsd or apcupsd runs: `localhost` if it is this one; otherwise its name or address (`nas.local`, `192.168.1.10`). |
| UPS (NUT) | Its name in upsd, as `upsc -l` lists it; the list offers the ones the server serves. Empty: the first. |
| Port | Advanced. 0: the usual one (3493 for NUT, 3551 for apcupsd). |

### Letting Kiosko in

Reading needs no user or password, but the server has to listen where Kiosko can reach it.

**NUT on another computer**: in its `upsd.conf`, a `LISTEN` line for an address Kiosko's computer can reach (`LISTEN 0.0.0.0 3493`, or that computer's own address), and `nut.conf` in `netserver` mode; then restart upsd. On a Synology: **Control Panel → Hardware & Power → UPS → Enable network UPS server**, and add Kiosko's address under **Permitted DiskStation devices**. In Home Assistant's NUT add-on, upsd already listens on port 3493.

**apcupsd on another computer**: in its `apcupsd.conf`, `NETSERVER on` and `NISIP 0.0.0.0` (it listens on 127.0.0.1 only by default); then restart apcupsd.

On the same computer as Kiosko, both already listen on `localhost`.

### Alerts with no widget

With a widget of the plugin on a screen, the UPS is asked every 15 seconds. To have the **alerts without any widget** (the power goes while another page is on), turn on **Watch for alerts without a widget** in the source's profile: the UPS is then asked always, and the alert comes over whatever page each screen shows.

| Alert | When | Level |
|---|---|---|
| Power cut | The UPS is on battery at two reads in a row (15 s), dated from the first. With the charge and the time left. Not for a self-test or a calibration (NUT's `CAL` and `ups.test.result`, apcupsd's `CAL`, `SELFTEST IP` or a transfer for a self-test): the widget says "Testing its battery" and nothing is kept. | warning, with a chime |
| UPS battery low | The battery is low (or the server is shutting things down). | critical, with a chime |
| Power is back | The power returns after a cut. With how long it was out. Five minutes. | info |
| UPS overloaded | More load than it can carry. | warning |
| Replace the UPS battery | The UPS says its battery should be replaced. | info |

## What it does on your machine

- **Network**: only the server you name (often `localhost`), on its UPS port, while a widget shows it or with the alerts switch on: one short conversation every 15 seconds (you can set it in Settings → Data sources, not under 5 seconds). Every widget showing the same UPS shares that one read. Nothing goes to the internet.
- **Files**: the power cuts it has seen (up to 20, start and end), in its own data folder, written when a cut begins or ends and once a minute during one (its last read on battery), so a restart in the middle of a cut does not lose it, and a cut whose reads stopped (Kiosko off, the screens asleep) ends at its last read on battery, not when reading starts again. A broken file is a fresh start. The load of the last hour stays in memory only, a sample each time it changes; a UPS not read for a day is forgotten.

## Widgets

### UPS — `ups/status`

The UPS at a glance. **On mains**: a battery with its charge, how long it would last at the present load, and the load. **On battery**: the time left, big, in amber (red when low), the charge, since when, and a bar that empties. It also says when the battery should be replaced, an overload, the bypass, and when the server has lost the UPS. It is painted again only when what it shows changes (the figures are rounded as shown), and every minute while on battery.

| Option | |
|---|---|
| Name | Empty: the UPS's model. |
| Only when something is wrong | On battery, battery low or to replace, overload, no contact. The alerts come all the same. |

![On mains](docs/status.png) ![Battery low, in German](docs/status-low.png) ![Battery to replace](docs/status-replace.png) ![Small, in Chinese](docs/status-small.png) ![No contact, in Chinese](docs/status-lost.png)

### UPS load — `ups/power`

What the UPS carries: the watts big (measured, or its share of the UPS's nominal power; the load in % when it says neither), the load of the last hour as a line, the mains voltage, and the last power cut (or since when it is on battery). On a wide bar, the figures on the left and the hour on the right.

| Option | |
|---|---|
| Show the last hour | The load since the widget came on, up to an hour, in steps (each value holds until the next). On by default: then it is painted every minute, as the hour moves on; off, only when the figures change. |

![On a 1920×462 bar](docs/power-bar.png) ![On a Kindle page, in the e-ink theme](docs/power-kindle.png)

Both widgets are quiet (`idle`) while all is well, so Kiosko can show other things; on battery they are urgent.

The pictures above are the samples the gallery and the store show too: a made-up UPS.

## Not included

- **UPSs plugged into this computer by USB with no NUT or apcupsd** (what the desktop's battery icon shows through UPower): install NUT or apcupsd; they are what shuts the computer down safely anyway.
- **Commands**: the plugin only reads. It never logs in to upsd, and never tests, mutes or turns off the UPS.
- **SNMP cards and vendor software** (PowerChute, Eaton IPM): NUT reads most SNMP cards (`snmp-ups` driver) and the plugin reads NUT.

## Tested against

- **Recorded answers** (src/fixtures): a real upsd 2.8.0 serving NUT's dummy-ups driver (on mains, on battery, battery low, battery to replace, an unknown UPS, a driver not running) and a real apcupsd 3.14.14 (on mains, on battery, shutting down, no UPS). The protocols' readers over fake servers that answer with them, slowly and in pieces; time-outs, closed ports, endless answers; a power cut from start to end with Kiosko restarted in the middle; every alert in each language; both widgets in every state at sizes from 160×90 to 1920×462, in the e-ink theme too, painting inside their box.
- **A Kiosko 0.2.29 sandbox**, live, the plugin isolated in its own process, with two UPSs as two profiles of the source (upsd with NUT's dummy-ups driver, and apcupsd as a net slave), both watched for alerts: on mains, a power cut (the alert over every screen, also one with only a clock), Kiosko restarted in the middle of it (the same cut, the alert already seen stays seen), the battery running low (a new, critical alert), the power back, and the driver stopped (no contact).

## Develop

```sh
npm install
npm test        # protocols, states, power cuts, alerts, every widget at many sizes
npm run check   # types
npm run build   # dist/index.js
```

## Licence

MIT. Protocols, recorded answers and trademarks: see [NOTICE](NOTICE).
