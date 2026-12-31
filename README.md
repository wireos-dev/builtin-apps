# Built-in apps

[繁體中文](docs/translations/zh-TW/README.md) · [简体中文](docs/translations/zh-CN/README.md)

The apps that come with [WireOS](https://github.com/wireos-dev/wireos).
Each is a [ViewWire](https://github.com/wireos-dev/viewwire) app that runs
as a process of its own: WireOS's launcher service starts it and shows it on the
user's display.

| App | What it is |
|---|---|
| [`calculator`](calculator) | A calculator |
| [`calendar`](calendar) | A calendar: a month of days, a day of hours, and events in the user's time zone |
| [`reminders`](reminders) | One list of reminders, each completed with a check box, optionally due on a day or at a time, with an alert when its alarm goes off |
| [`notes`](notes) | Notes in nested folders, written as rich text and kept as Markdown, formatted from a toolbar or the system menu |
| [`clock`](clock) | World clocks, alarms, a stopwatch, and a countdown timer, whose alerts show on the screen while WireOS is open |
| [`weather`](weather) | The weather now, by the hour, and for a week at the user's places, from [Open-Meteo](https://open-meteo.com), fetched through WireOS's fetcher |

## Build and test

The apps are written in TypeScript, and are built and checked from
WireOS, which provides ViewWire and Bun:

```sh
./scripts/make-world.sh --local    # in wireos
./scripts/check-world.sh
```

An app that talks to the system, as the notes do for the system menu,
also uses WireOS's package, which the scripts reach through
`WIREOS_DIR`, as the scripts of wireos set it.

An app is not run by hand: it speaks the ViewWire protocol on its standard
input, which the launcher service passes to it as a Unix domain socket. To see the
apps, run WireOS.

## License

[MIT](LICENSE)
