<?php
declare(strict_types=1);

namespace tpext\poster\service;

use Intervention\Image\Drivers\Gd\Driver as GdDriver;
use Intervention\Image\ImageManager;
use Intervention\Image\Interfaces\ImageInterface;
use InvalidArgumentException;
use RuntimeException;

/**
 * 配置式海报渲染引擎
 *
 * 配置结构：
 * [
 *   'width' => 750, 'height' => 1334,          // 画布尺寸（必填）
 *   'background' => '#ffffff',                  // 颜色编码（# 开头）或图片源（自动判断），图片自动 cover 铺满
 *   'background_img' => '图片源',                // 背景图，叠加在 background 之上（自动 cover 铺满），可省略
 *   'format' => 'png'|'jpg'|'webp',             // 输出格式，默认 png
 *   'quality' => 90,                            // jpg/webp 质量
 *   'output_width' => 375, 'output_height' => 667, // 可选，输出前整体缩放
 *   'padding' => 40,                            // 可选，安全边距（四边），元素不能紧贴画布边缘
 *   'padding_top' / 'padding_right' / 'padding_bottom' / 'padding_left' => int, // 可选，覆盖对应边
 *   'layers' => [                               // 图层按数组顺序自底向上叠加
 *     // 图片图层
 *     ['type' => 'image', 'src' => ..., 'x' => 0, 'y' => 0,
 *      'width' => 120, 'height' => 120,          // 可选；只给一边则等比缩放
 *      'fit' => 'cover'|'stretch',               // 双边缩放模式，默认 cover
 *      'radius' => 60,                           // 圆角半径，=宽高一半即圆形
 *      'opacity' => 100,                         // 0-100
 *      'align' => 'left'|'center'|'right',       // 水平定位：right 时 x=与右边（安全区边缘）距离，center 时 x 失效
 *      'valign' => 'top'|'middle'|'bottom'],     // 垂直定位：bottom 时 y=与底边（安全区边缘）距离，middle 时 y 失效
 *     // 文字图层
 *     ['type' => 'text', 'text' => '内容', 'x' => 40, 'y' => 100,
 *      'size' => 32, 'color' => '#333333',       // 颜色支持 #RGB/#RRGGBB/#RRGGBBAA
 *      'font' => 'yahei'|字体文件路径,            // 缺省用扩展配置 default_font
 *      'bold' => true, 'italic' => false,
 *      'max_width' => 500,                       // 自动断行
 *      'line_height' => 1.4,
 *      'text_align' => 'left'|'center'|'right',  // 框内行对齐（多行/断行时每行在块内的水平对齐），默认 left
 *      'align' => 'left'|'center'|'right',       // 块水平定位（right 时 x=与右边距离，center 时 x 失效）
 *      'valign' => 'top'|'middle'|'bottom'],     // 块垂直定位（bottom 时 y=与底边距离，middle 时 y 失效）
 *     // 二维码图层
 *     ['type' => 'qrcode', 'content' => 'https://...', 'x' => 0, 'y' => 0,
 *      'size' => 160, 'ecc' => 'M', 'margin' => 2,
 *      'align' => 'left'|'center'|'right',       // 同图片图层
 *      'valign' => 'top'|'middle'|'bottom'],
 *   ],
 * ]
 *
 * 变量：src/text/content/background/background_img 支持 think-template 语法
 *   - {$var}                → 从渲染 data 取值，缺省输出空串
 *   - {$var|default='xx'}   → 变量缺省时用兜底值（变量缺省时图层跳过）
 */
class PosterRenderer
{
    private ImageManager $manager;

    public function __construct(?ImageManager $manager = null)
    {
        $this->manager = $manager ?? new ImageManager(new GdDriver());
    }

    /**
     * 由模板行合成渲染配置：config JSON 解码，宽高/格式/质量用模板列兜底
     * @param array|\ArrayAccess $tpl 模板记录（think Model 或数组）
     */
    public static function configFromTemplate(array|\ArrayAccess $tpl): array
    {
        $config = json_decode((string)($tpl['config'] ?? ''), true);
        if (!is_array($config)) {
            throw new RuntimeException('模板配置不是合法 JSON');
        }
        $config['width'] = (int)($config['width'] ?? $tpl['width'] ?? 0);
        $config['height'] = (int)($config['height'] ?? $tpl['height'] ?? 0);
        $config['format'] = (string)($config['format'] ?? $tpl['format'] ?? 'png');
        $config['quality'] = (int)($config['quality'] ?? $tpl['quality'] ?? 90);

        return $config;
    }

    /**
     * @return array{binary:string, mime:string, ext:string, width:int, height:int}
     */
    public function render(array $config, array $data = []): array
    {
        $w = (int)($config['width'] ?? 0);
        $h = (int)($config['height'] ?? 0);
        if ($w < 1 || $h < 1) {
            throw new InvalidArgumentException('画布尺寸 width/height 必须为正整数');
        }

        $canvas = $this->manager->create($w, $h);
        $this->drawBackground($canvas, $config['background'] ?? null, $config['background_img'] ?? null, $data);

        $layers = $config['layers'] ?? [];
        if (!is_array($layers)) {
            throw new InvalidArgumentException('layers 必须是数组');
        }

        $box = self::contentBox($config);

        foreach ($layers as $i => $layer) {
            if (!is_array($layer)) {
                throw new InvalidArgumentException("layers[{$i}] 必须是对象/数组");
            }
            $layer['_box'] = $box;
            $type = (string)($layer['type'] ?? '');
            match ($type) {
                'image' => $this->drawImage($canvas, $layer, $data),
                'text' => $this->drawText($canvas, $layer, $data),
                'qrcode' => $this->drawQrcode($canvas, $layer, $data),
                default => throw new InvalidArgumentException("layers[{$i}].type 不支持: {$type}（支持 image/text/qrcode）"),
            };
        }

        $ow = isset($config['output_width']) ? (int)$config['output_width'] : null;
        $oh = isset($config['output_height']) ? (int)$config['output_height'] : null;
        $hasW = $ow !== null && $ow > 0;
        $hasH = $oh !== null && $oh > 0;
        if ($hasW && $hasH) {
            $canvas->resize($ow, $oh);
        } elseif ($hasW || $hasH) {
            $canvas->scale($hasW ? $ow : null, $hasH ? $oh : null);
        }

        return $this->encode($canvas, (string)($config['format'] ?? 'png'), (int)($config['quality'] ?? 90));
    }

    private function drawBackground(ImageInterface $canvas, mixed $background, mixed $backgroundImg, array $data): void
    {
        $bg = Variables::resolve($background, $data);
        if ($bg !== null && $bg !== '') {
            if (!is_string($bg)) {
                throw new InvalidArgumentException('background 仅支持颜色编码或图片源字符串');
            }
            if (str_starts_with(ltrim($bg), '#')) {
                $canvas->fill($bg);
            } else {
                $img = ImageLoader::load($this->manager, $bg);
                $img->cover($canvas->width(), $canvas->height());
                $canvas->place($img, 'top-left', 0, 0);
            }
        }

        $bgImg = Variables::resolve($backgroundImg, $data);
        if ($bgImg !== null && $bgImg !== '') {
            if (!is_string($bgImg)) {
                throw new InvalidArgumentException('background_img 仅支持图片源字符串');
            }
            $img = ImageLoader::load($this->manager, $bgImg);
            $img->cover($canvas->width(), $canvas->height());
            $canvas->place($img, 'top-left', 0, 0);
        }
    }

    private function drawImage(ImageInterface $canvas, array $layer, array $data): void
    {
        $src = Variables::resolve($layer['src'] ?? null, $data);
        if ($src === null || $src === '') {
            return; // 变量缺省时跳过该图层
        }
        $img = ImageLoader::load($this->manager, $src);

        $lw = isset($layer['width']) && (int)$layer['width'] > 0 ? (int)$layer['width'] : null;
        $lh = isset($layer['height']) && (int)$layer['height'] > 0 ? (int)$layer['height'] : null;
        if ($lw !== null && $lh !== null) {
            $fit = strtolower((string)($layer['fit'] ?? 'cover'));
            if ($fit === 'stretch') {
                $img->resize($lw, $lh);
            } else {
                $img->cover($lw, $lh);
            }
        } elseif ($lw !== null || $lh !== null) {
            $img->scale($lw, $lh); // 单边给值时等比缩放
        }

        if (!empty($layer['radius'])) {
            GdFx::rounded($img, (int)$layer['radius']);
        }

        $opacity = max(0, min(100, (int)($layer['opacity'] ?? 100)));
        [$px, $py] = self::layoutPos($layer, $img->width(), $img->height(), $layer['_box']);
        $canvas->place($img, 'top-left', $px, $py, $opacity);
    }

    private function drawText(ImageInterface $canvas, array $layer, array $data): void
    {
        $text = Variables::resolve($layer['text'] ?? '', $data);
        if ($text === null || (string)$text === '') {
            return;
        }
        TextRenderer::render($canvas, $this->manager, $layer, (string)$text);
    }

    private function drawQrcode(ImageInterface $canvas, array $layer, array $data): void
    {
        $content = Variables::resolve($layer['content'] ?? null, $data);
        if ($content === null || (string)$content === '') {
            return;
        }
        $img = QrRenderer::make($this->manager, (string)$content, (int)($layer['size'] ?? 160), $layer);
        $opacity = max(0, min(100, (int)($layer['opacity'] ?? 100)));
        [$px, $py] = self::layoutPos($layer, $img->width(), $img->height(), $layer['_box']);
        $canvas->place($img, 'top-left', $px, $py, $opacity);
    }

    /**
     * 安全边距内容区：padding（四边简写）+ padding_top/right/bottom/left 覆盖
     * @return array{x:int,y:int,w:int,h:int}
     */
    private static function contentBox(array $config): array
    {
        $w = (int)($config['width'] ?? 0);
        $h = (int)($config['height'] ?? 0);
        $pad = max(0, (int)($config['padding'] ?? 0));

        $pl = max(0, (int)($config['padding_left'] ?? $pad));
        $pt = max(0, (int)($config['padding_top'] ?? $pad));
        $pr = max(0, (int)($config['padding_right'] ?? $pad));
        $pb = max(0, (int)($config['padding_bottom'] ?? $pad));

        return [
            'x' => $pl,
            'y' => $pt,
            'w' => max(0, $w - $pl - $pr),
            'h' => max(0, $h - $pt - $pb),
        ];
    }

    /**
     * 相对画布定位：center/middle 忽略对应坐标；right/bottom 时 x/y 为与右边/底边（安全区边缘）的距离；所有定位约束在安全边距内容区内
     * @param array{x:int,y:int,w:int,h:int} $box
     * @return array{0:int,1:int} [放置x, 放置y]
     */
    private static function layoutPos(array $layer, int $w, int $h, array $box): array
    {
        $align = strtolower((string)($layer['align'] ?? 'left'));
        $valign = strtolower((string)($layer['valign'] ?? 'top'));
        $x = (int)($layer['x'] ?? 0);
        $y = (int)($layer['y'] ?? 0);

        $px = match ($align) {
            'center' => $box['x'] + intdiv($box['w'] - $w, 2),
            'right' => max($box['x'], min($box['x'] + $box['w'] - $w, $box['x'] + $box['w'] - $w - max(0, $x))),
            default => max($box['x'], min($x, $box['x'] + $box['w'] - $w)),
        };
        $py = match ($valign) {
            'middle' => $box['y'] + intdiv($box['h'] - $h, 2),
            'bottom' => max($box['y'], min($box['y'] + $box['h'] - $h, $box['y'] + $box['h'] - $h - max(0, $y))),
            default => max($box['y'], min($y, $box['y'] + $box['h'] - $h)),
        };

        return [$px, $py];
    }

    /**
     * @return array{binary:string, mime:string, ext:string, width:int, height:int}
     */
    private function encode(ImageInterface $canvas, string $format, int $quality): array
    {
        $quality = max(10, min(100, $quality));
        switch (strtolower($format)) {
            case 'jpg':
            case 'jpeg':
                return [
                    'binary' => (string)$canvas->toJpeg(quality: $quality),
                    'mime' => 'image/jpeg',
                    'ext' => 'jpg',
                ] + self::size($canvas);
            case 'webp':
                return [
                    'binary' => (string)$canvas->toWebp(quality: $quality),
                    'mime' => 'image/webp',
                    'ext' => 'webp',
                ] + self::size($canvas);
            case 'png':
                return [
                    'binary' => (string)$canvas->toPng(),
                    'mime' => 'image/png',
                    'ext' => 'png',
                ] + self::size($canvas);
            default:
                throw new InvalidArgumentException("输出格式不支持: {$format}（支持 png/jpg/webp）");
        }
    }

    private static function size(ImageInterface $canvas): array
    {
        return ['width' => $canvas->width(), 'height' => $canvas->height()];
    }
}
