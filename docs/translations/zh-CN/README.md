# 内置 app

[English](../../../README.md) · [繁體中文](../zh-TW/README.md)

> 本文译自英文版 README。内容以英文版为准，译文可能落后于英文版。

随 [WireOS](https://github.com/wireos-dev/wireos) 一起提供的 app。每一个都是
[ViewWire](https://github.com/wireos-dev/viewwire) app，各自作为独立的进程运行：
由 WireOS 的 launcher service（启动器服务）启动它，并把它显示在用户的显示端（display）上。

| App | 说明 |
|---|---|
| [`calculator`](../../../calculator) | 计算器 |
| [`calendar`](../../../calendar) | 日历：月视图、按小时排列的日视图，以及按用户时区显示的事件 |
| [`reminders`](../../../reminders) | 提醒事项：单一列表，用复选框完成；可设置到期日或时间，闹钟响起时显示提示 |
| [`notes`](../../../notes) | 备忘录：放在嵌套文件夹中，以富文本撰写、以 Markdown 存储，可从工具栏或系统菜单（system menu）设置格式 |
| [`clock`](../../../clock) | 时钟：世界时钟、闹钟、秒表与倒计时器；WireOS 打开时，提示显示在屏幕上 |
| [`weather`](../../../weather) | 天气：用户各地点的当前天气、逐时与一周预报，数据来自 [Open-Meteo](https://open-meteo.com)，通过 WireOS 的抓取程序（fetcher）获取 |

## 构建与测试

这些 app 用 TypeScript 编写，由 WireOS 来构建和检查，ViewWire 和 Bun 也由 WireOS
一并提供：

```sh
./scripts/make-world.sh --local    # 在 wireos 中
./scripts/check-world.sh
```

与系统通信的 app（例如备忘录需要系统菜单），也会用到 WireOS 的包；脚本通过
`WIREOS_DIR` 找到它，wireos 的脚本会设置这个变量。

App 不是手动运行的：它在自己的标准输入上使用 ViewWire 协议通信，而这个标准输入是
launcher service 以 Unix 域套接字（Unix domain socket）的形式交给它的。想看这些
app，请运行 WireOS。

## 许可证

[MIT](../../../LICENSE)
