# 已知问题

本页记录已在真机复现、当前版本尚未解决的问题。每条给出触发条件、现象、原因与规避方式。

## 本机导出报 `'Dot' object is not callable`（待解决）

Web 导出与「本机渲染」不是同一套实现：前者在浏览器内跑 manim-web，后者调用本机安装的 Manim CLI 渲染 mp4。`TracedPath` 这个名字在两边都有，但第一个参数的契约相反，同一行代码无法同时成立。

### 触发条件

给 `TracedPath` 的第一个位置参数传一个元素对象：

```python
pen = Dot(radius=0.001)
wave = TracedPath(pen, stroke_color=YELLOW, stroke_width=4)
```

### 现象

Web 导出正常出片；本机导出在画面更新阶段抛出 `TypeError: 'Dot' object is not callable`，堆栈落在 `TracedPath.update_path`，即轨迹点被当成函数调用。

### 原因

| 运行时 | 构造签名 | 传元素 | 传方法（`pen.get_center`） |
| --- | --- | --- | --- |
| Manim CE 0.22.0（本机 CLI） | `TracedPath(traced_point_func: Callable, ...)` | `update_path` 中执行 `self.traced_point_func()`，抛 `TypeError` | 正常 |
| manim-web（浏览器） | `TracedPath(trackedMobject: Mobject, options?)` | 正常，构造时读取 `trackedMobject.getCenter()` | 构造时抛 `getCenter is not a function` |

两种写法各自只在一边成立，因此不存在一份同时适用于两条导出路径的代码。

### 规避

先确定这条动画走哪条导出路径，再按那条路径的契约写。

| 导出路径 | 写法 |
| --- | --- |
| Web 导出 | `TracedPath(pen)` |
| 本机渲染 | `TracedPath(pen.get_center)` |

两条路径都要用，就得在同一份代码里按运行时分派，插件目前不提供这种分派。

另外，本插件的预检跑在浏览器运行时内，只验证代码能否在 manim-web 上成立。这类只在本机 Manim 上失败的问题不会在预检阶段暴露，卡片照样渲染，直到导出时才报错。

### 状态

待解决。可行方向是核心包在浏览器运行时为 `TracedPath` 加一层适配：收到可调用对象时用一个内部元素承接位置，并用调用结果驱动它，使标准 Manim 的写法在浏览器内同样成立。适配的代价与边界尚未评估。
