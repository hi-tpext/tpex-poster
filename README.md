# 海报引擎（poster.engine）

tpext 扩展：配置式海报渲染引擎。一份 JSON 配置 + 渲染数据即可输出图片，无需写绘图代码。

图像基于 intervention/image v3（GD 驱动），二维码基于 chillerlan/php-qrcode v5。

## 功能

- 后台模板管理（`/admin/poster/index`）：模板 CRUD、编码唯一校验、启用/停用、列表预览
- **在线设计器**（列表「设计」按钮，`/admin/poster/editor?id=x`）：画布拖拽/缩放、图层增删复制排序、属性面板、JSON 源码双向同步、未保存配置即时渲染预览、变量试填预览、一键保存
- 渲染服务 `tpext\poster\service\*`：与 UI 无关，业务代码可直接调用
- 图层：image（圆角、cover/stretch、透明度）、text（中文断行、粗体、斜体、对齐）、qrcode
- 相对布局：所有图层支持 `align` / `valign`。`right` 时 x 为与右边（安全区边缘）的距离，`bottom` 时 y 为与底边的距离；`center`/`middle` 对应轴由画布自动计算
- 变量：`{$var}` / `{$var|default="xx"}`（think-template 语法）；变量缺省时图层跳过
- 输出 png / jpg / webp，可设质量与整体缩放

## 目录结构

```
extend/tpext/poster/
├── common/Module.php            # 扩展入口（模块绑定、菜单）
├── composer.json                # composer 安装支持（psr-4: tpext\poster\ → 包根）
├── helper.php                   # composer 模式下注册扩展到 ExtLoader
├── basepath.txt                 # 扩展管理 zip 安装时的基础目录（tpext，与命名空间对应）
├── config.php                   # 扩展参数：字体目录、默认字体、二维码容错/边距
├── data/install.sql             # 安装时建 poster_template 表
├── admin/controller/Poster.php  # 后台模板管理 + 在线设计器接口
├── admin/view/poster/editor.html  # 设计器页面模板（builder->fetch 渲染，{$bootJson|raw} 注入引导数据）
├── admin/model/PosterTemplate.php
├── assets/                      # 设计器静态资源（editor.css / editor.js / 二维码与图片占位 SVG，随扩展发布复制到 public/assets/posterengine/）
├── README.md
└── service/                     # 渲染核心
    ├── PosterRenderer.php       # 渲染入口，配置结构见类注释
    ├── TextRenderer.php         # 文字绘制（中文断行、粗体、斜体、对齐）
    ├── FontResolver.php         # 字体解析
    ├── QrRenderer.php           # 二维码
    ├── ImageLoader.php          # 图片加载（http / 本地路径，不支持 base64）
    ├── GdFx.php                 # 圆角等 GD 特效
    └── Variables.php            # 变量解析
```

## 安装

同时支持 **composer** 与 **extend** 两种安装方式，二选一：

### 方式一：composer 安装（推荐）

```bash
composer require ichynul/tpex-poster
```

包通过 `helper.php`（composer files autoload）向 `ExtLoader::addClassMap` 注册扩展入口，自动被发现。依赖 `intervention/image ^3`、`chillerlan/php-qrcode ^5` 由 composer 自动解析。

### 方式二：extend 安装

把扩展包完整放入 `extend/tpext/poster/`（保持包内目录结构，命名空间 `tpext\poster\`）。tpextmanager 会自动扫描 `extend/` 目录发现扩展（依据 `/*tpext_extension*/` 标记与 Module 属性特征）；`basepath.txt` 保证从扩展管理 zip 安装时解压到 `extend/tpext/poster/`。

> 两种方式不要同时使用；extend 与 composer 同时存在时类会优先从 vendor 加载。

### 完成安装

进入后台「扩展管理」对「海报引擎」执行安装：自动创建 `poster_template` 表、写入菜单、发布静态资源到 `public/assets/posterengine/`。

升级到 1.1.0 后请在「扩展管理 → 海报引擎」执行一次「更新」，以同步在线设计器的权限节点（editor / saveDesign / renderPreview）并发布静态资源。

## 在线设计器

模板列表行点「设计」进入，能力：

- **画布**：等比缩放适配（适配 / － / ＋），画布区域拖拽移动图层，图片与二维码右下角方块调整尺寸，选中后方向键微调（Shift ×10）
- **图层**：添加 文字/图片/二维码，列表拖动排序或上移/下移（自底向上叠加）、复制、删除；选中图层在画布上临时置顶显示，便于编辑被遮挡元素（不影响保存与渲染顺序）
- **图层属性**：坐标、图片源/宽高/fit/圆角/透明度、文本/字号/颜色/字体/断行宽/行高/对齐、二维码内容/边长/容错/静区；图片源支持本地上传（走 tpextbuilder 上传接口，存入附件库）与从附件库选择已上传图片
- **画布属性**：宽高、背景色或背景图、输出格式/质量/整体缩放
- **JSON**：配置源码双向编辑（「应用」生效，非法 JSON 会被拒绝且不影响当前状态）
- **渲染预览**：把当前（未保存）配置 POST 到 `renderPreview` 即时出图；保存走 `saveDesign`，整体写回 `config` 列并同步宽高/格式/质量列
- **变量试填**：一键收集配置中所有 `{$var}` 变量并列出，填值后弹出渲染预览（留空使用 `default` 兜底）；试填值仅本次会话内存有效，刷新/离开页面即失效，不会写入模板

设计器画布为 HTML 近似渲染（字体断行等与 GD 有细微差异），精确效果以「渲染预览」为准。变量图层显示 `default` 兜底值或 `[变量:名]` 占位。

设计器静态资源走 tpext 扩展发布流程：扩展 `assets/` 目录在安装/更新时自动复制到 `public/assets/posterengine/`，页面按 `/assets/posterengine/editor.css|js` 引用，版本号由 builder 统一管理。资源有改动时在「扩展管理 → 海报引擎」执行一次「更新」即可重新发布。

## 代码调用

```php
use tpext\poster\service\PosterRenderer;

$data = [
	'nickname' => '李四',
	'team' => '战狼',
	'link' => 'http://xxxx.com/uid=1',
];

$result = (new PosterRenderer())->render($config, $data);
// ['binary' => 图片二进制, 'mime' => 'image/png', 'ext' => 'png', 'width' => int, 'height' => int]
```

返回字段说明：

| 字段 | 说明 |
|---|---|
| binary | 图片二进制内容（已编码的完整文件字节流） |
| mime | `image/png` / `image/jpeg` / `image/webp` |
| ext | 扩展名 `png` / `jpg` / `webp` |
| width / height | 输出尺寸（配置了 `output_width/output_height` 缩放时与画布尺寸不同） |

保存为图片文件：

```php
// 直接写盘（目录不存在时需先创建）
$path = $yourPath . '/posterxxx.' . $result['ext'];
file_put_contents($path, $result['binary']);
```

HTTP 直出图片（扩展内置接口的做法）：

```php
return response($result['binary'], 200, ['Content-Type' => $result['mime']]);
```

渲染已设计模板，可用

```php
$id = 1;
$tpl = PosterTemplate::where('id', $id)->find();
if (!$tpl) {
	$this->error('模板不存在');
}
$config = PosterRenderer::configFromTemplate($tpl);// 解码并合并模板列兜底值。
$result = (new PosterRenderer())->render($config, $data);
```

## 配置结构

顶层字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| width / height | int | 画布尺寸，必填 |
| background | string | 颜色编码（`#` 开头，如 `#ffffff`）或图片源，自动判断；图片自动 cover 铺满；可为变量 |
| background_img | string | 背景图，叠加在 background 之上（自动 cover 铺满）；可为变量 |
| format | string | 输出格式 `png` / `jpg` / `webp`，默认 `png` |
| quality | int | jpg/webp 质量 10-100，默认 90 |
| output_width / output_height | int | 可选，输出前整体缩放（只给一边等比） |
| padding | int | 可选，安全边距（px），四边同时生效；设置后所有图层被约束在安全区内，不能紧贴画布边缘 |
| padding_top / padding_right / padding_bottom / padding_left | int | 可选，覆盖对应边的安全边距 |
| layers | array | 图层列表，按顺序自底向上叠加 |

图层类型 `image`：

| 字段 | 说明 |
|---|---|
| src | 图片源：http(s) URL / 本地路径 / public 下相对路径（不支持 base64 data URI） |
| x, y | 坐标；align 为 right 时 x=与右边距离，valign 为 bottom 时 y=与底边距离，center/middle 对应轴失效 |
| width, height | 目标尺寸；只给一边则等比缩放 |
| fit | 双边缩放模式 `cover`（裁剪铺满，默认）/ `stretch`（拉伸） |
| radius | 圆角半径，等于宽高一半即圆形 |
| opacity | 不透明度 0-100 |
| align | 水平定位 `left`（默认，x=距左）/ `center`（水平居中）/ `right`（x=与右边距离） |
| valign | 垂直定位 `top`（默认，y=距顶）/ `middle`（垂直居中）/ `bottom`（y=与底边距离） |

图层类型 `text`：

| 字段 | 说明 |
|---|---|
| text | 文本内容，可为变量 |
| x, y | 坐标；align 为 right 时 x=与右边距离，valign 为 bottom 时 y=与底边距离，center/middle 对应轴失效 |
| size | 字号 px |
| color | `#RGB` / `#RRGGBB` / `#RRGGBBAA` |
| font | `yahei` `simhei` `simkai` `simsun` `dengxian` `arial` `times`，或字体文件绝对路径 |
| bold / italic | 粗体 / 斜体 |
| max_width | 自动断行宽度（支持中文逐字断行） |
| line_height | 行高倍数，默认 1.4 |
| text_align | 框内行对齐 `left`（默认）/ `center` / `right`：多行/断行时每行在块宽内的水平对齐，独立于 align 定位 |
| align | 块水平定位 `left` / `center` / `right`（x=与右边距离） |
| valign | 块垂直定位 `top` / `middle` / `bottom`（y=与底边距离） |

图层类型 `qrcode`：

*二维码只支持简单的字符串、网址编码，如果是复杂的如微信二维码、小程序码，应该使用图片类型，图片路径使用变量传入已生成后的文件路径*

| 字段 | 说明 |
|---|---|
| content | 二维码内容，可为变量 |
| x, y, size | 位置与边长；align 为 right 时 x=与右边距离，valign 为 bottom 时 y=与底边距离，center/middle 对应轴失效 |
| ecc | 纠错级别 `L` / `M` / `Q` / `H`，缺省用扩展设置 |
| margin | 静区边距，缺省用扩展设置 |
| opacity | 不透明度 0-100 |
| align | 同图片图层 |
| valign | 同图片图层 |

### 变量

`src` / `text` / `content` / `background` / `background_img` 的值支持两种形态：

1. TP 模板语法（think-template 解析）：
   - `{$img}` —— 从渲染数据取值，缺省输出空串
   - `{$img|default="xx"}` —— 变量缺省时用兜底值
   - 支持点语法 `{$user.name|default="匿名"}` 及其它 think-template 修饰符
   - 默认关闭 htmlentities 转义，URL 查询串不会被破坏；需要原样输出可用 `|raw`
2. 固定字符串，原样使用（不含花括号的值不进模板引擎）。

变量缺省（取不到值）时该图层跳过，与原有行为一致。

## 演示配置

即内置演示模板（编码 `demo`）的完整配置。头像使用真实文件 `public/uploads/images/demo-avatar.png`：

```json
{
  "width": 750,
  "height": 1200,
  "background": "#f5f6f8",
  "format": "png",
  "quality": 90,
  "layers": [
    { "type": "text", "text": "低代码海报引擎", "x": 50, "y": 100, "size": 64, "color": "#1f2430", "font": "yahei", "bold": true },
    { "type": "text", "text": "一次配置 · 处处出图", "x": 52, "y": 204, "size": 30, "color": "#8a94a6", "font": "yahei" },
    { "type": "image", "src": "/uploads/images/demo-avatar.png", "x": 50, "y": 320, "width": 120, "height": 120, "radius": 60 },
    { "type": "text", "text": "{$nickname|default=\"微信用户\"}", "x": 200, "y": 345, "size": 36, "color": "#222222", "font": "yahei", "bold": true },
    { "type": "text", "text": "邀请你加入 {$team|default=\"小队\"} 小队", "x": 200, "y": 400, "size": 26, "color": "#888888", "font": "yahei" },
    { "type": "text", "text": "这是斜体示例：Italic via shear transform。支持中文断行与变量替换，全部由配置驱动生成，无需改动任何代码。", "x": 50, "y": 520, "size": 28, "color": "#555555", "font": "yahei", "italic": true, "max_width": 650, "line_height": 1.5 },
    { "type": "qrcode", "content": "{$link|default=\"https://example.com/join?code=88\"}", "x": 50, "y": 800, "size": 180, "margin": 2 },
    { "type": "text", "text": "扫码查看详情", "x": 260, "y": 875, "size": 28, "color": "#666666", "font": "simhei" },
    { "type": "text", "text": "Powered by poster.engine", "x": 50, "y": 1140, "size": 20, "color": "#aaaaaa", "font": "yahei" }
  ]
}
```

## 扩展设置

后台「扩展管理 → 海报引擎 → 参数设置」：

- `font_dir`：字体目录，默认 `C:\Windows\Fonts`；以 `/` 或盘符（如 `C:`）开头视为绝对路径，其它视为相对网站根目录的路径（如 `public/fonts`）
- `default_font`：文字图层缺省字体名，默认 `yahei`
- `qr_ecc` / `qr_margin`：二维码缺省纠错级别与静区边距

## 设计器接口（后台）

| Action | 方法 | 说明 |
|---|---|---|
| `editor?id=x` | GET | 设计器页面（builder 内容区渲染） |
| `saveDesign` | POST | `id` + `config`(JSON 字符串) + `__token__`，校验后入库 |
| `renderPreview` | POST | `config`(JSON 字符串) + `__token__`，返回渲染图片二进制 |
| `preview?id=x` | GET | 按已保存模板渲染预览图 |
