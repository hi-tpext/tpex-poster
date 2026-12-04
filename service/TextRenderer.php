<?php
declare(strict_types=1);

namespace tpext\poster\service;

use Intervention\Image\ImageManager;
use Intervention\Image\Interfaces\ImageInterface;
use RuntimeException;

/**
 * 文字图层渲染（GD 原生绘制）
 *
 * - 换行：按字符宽度计算，中文可断行、英文单词不拆断
 * - 粗体：优先使用字族 bold 变体，否则水平重绘加粗
 * - 斜体：优先使用字族 italic 变体，否则整体错切合成
 */
class TextRenderer
{
    public static function render(ImageInterface $canvas, ImageManager $manager, array $cfg, string $text): void
    {
        $x = (int)($cfg['x'] ?? 0);
        $y = (int)($cfg['y'] ?? 0);
        // 配置的 size 语义为 px；imagettftext/imagettfbbox 的字号单位是 pt（GD 按 96dpi 渲染，pt×4/3=px），
        // 直接传入会把文字渲染大 1/3，此处统一换算为 pt
        $size = max(6, (int)($cfg['size'] ?? 24));
        $gdSize = $size * 72 / 96;
        $bold = !empty($cfg['bold']);
        $italic = !empty($cfg['italic']);
        [$fontFile, $realBold, $realItalic] = FontResolver::resolve($cfg['font'] ?? null, $bold, $italic);
        if ($fontFile === null) {
            throw new RuntimeException('未找到可用字体文件，请检查海报引擎扩展的字体目录配置');
        }
        [$r, $g, $b, $a] = self::parseColor((string)($cfg['color'] ?? '#333333'));
        $align = strtolower((string)($cfg['align'] ?? 'left'));
        $valign = strtolower((string)($cfg['valign'] ?? 'top'));
        // 框内行对齐（多行/断行时每行在块宽内的水平对齐），独立于 align 块定位
        $textAlign = strtolower((string)($cfg['text_align'] ?? 'left'));
        $lineHeight = max(0.8, (float)($cfg['line_height'] ?? 1.4));
        $maxWidth = isset($cfg['max_width']) && (int)$cfg['max_width'] > 0 ? (int)$cfg['max_width'] : null;

        if ($maxWidth !== null) {
            $text = self::wrap($text, $gdSize, $fontFile, $maxWidth);
        }

        $lines = preg_split('/\n/u', $text) ?: [];
        if ($lines === []) {
            return;
        }

        $lineH = (int)round($size * $lineHeight);
        [$asc, $desc] = self::ascDesc(self::firstInkLine($lines), $gdSize, $fontFile);
        $blockW = self::blockWidth($lines, $gdSize, $fontFile);
        $blockH = $lineH * (count($lines) - 1) + $asc + $desc;
        $boxW = $maxWidth ?? (int)ceil($blockW);

        // 安全边距内容区（PosterRenderer 注入 _box；独立调用时退化为整个画布）
        $box = isset($cfg['_box']) && is_array($cfg['_box'])
            ? $cfg['_box']
            : ['x' => 0, 'y' => 0, 'w' => $canvas->width(), 'h' => $canvas->height()];

        if ($italic && !$realItalic) {
            self::drawSheared($canvas, $manager, $lines, $fontFile, $gdSize, $x, $y, $r, $g, $b, $a, $align, $valign, $textAlign, $lineH, $boxW, $blockH, $asc, $box);
        } else {
            self::drawStraight($canvas, $lines, $fontFile, $gdSize, $x, $y, $r, $g, $b, $a, $align, $valign, $textAlign, $lineH, $boxW, $blockH, $asc, $box, $bold && !$realBold);
        }
    }

    /**
     * 相对画布定位：center/middle 忽略对应坐标；right/bottom 时 x/y 为与右边/底边（安全区边缘）的距离，其余钳制在安全边距内容区内
     * @param array{x:int,y:int,w:int,h:int} $box
     * @return array{0:int,1:int} [左上角x, 文字块顶部y]
     */
    private static function layoutPos(string $align, string $valign, int $x, int $y, int $boxW, int $blockH, array $box): array
    {
        $x0 = match ($align) {
            'center' => $box['x'] + intdiv($box['w'] - $boxW, 2),
            'right' => max($box['x'], min($box['x'] + $box['w'] - $boxW, $box['x'] + $box['w'] - $boxW - max(0, $x))),
            default => max($box['x'], min($x, $box['x'] + $box['w'] - $boxW)),
        };
        $y0 = match ($valign) {
            'middle' => $box['y'] + intdiv($box['h'] - $blockH, 2),
            'bottom' => max($box['y'], min($box['y'] + $box['h'] - $blockH, $box['y'] + $box['h'] - $blockH - max(0, $y))),
            default => max($box['y'], min($y, $box['y'] + $box['h'] - $blockH)),
        };

        return [$x0, $y0];
    }

    private static function drawStraight(
        ImageInterface $canvas,
        array $lines,
        string $fontFile,
        float $size,
        int $x,
        int $y,
        int $r,
        int $g,
        int $b,
        int $a,
        string $align,
        string $valign,
        string $textAlign,
        int $lineH,
        int $boxW,
        int $blockH,
        float $asc,
        array $box,
        bool $fakeBold
    ): void {
        $gd = $canvas->core()->native();
        if (!($gd instanceof \GdImage)) {
            throw new RuntimeException('文字图层需要 GD 画布');
        }
        imagealphablending($gd, true);
        $colorIdx = imagecolorallocatealpha($gd, $r, $g, $b, $a);

        // 相对画布定位：align/valign 启用时对应轴的 x/y 失效，约束在安全区内
        [$x0, $blockTop] = self::layoutPos($align, $valign, $x, $y, $boxW, $blockH, $box);
        $y0 = (int)$blockTop + (int)$asc;
        foreach ($lines as $i => $line) {
            if ($line === '') {
                continue;
            }
            $lw = self::lineWidth($line, $size, $fontFile);
            $lx = match ($textAlign) {
                'center' => $x0 + (int)(($boxW - $lw) / 2),
                'right' => $x0 + $boxW - (int)$lw,
                default => $x0,
            };
            $by = $y0 + $i * $lineH;
            imagettftext($gd, $size, 0, $lx, $by, $colorIdx, $fontFile, $line);
            if ($fakeBold) {
                $boldPx = max(1, (int)round($size / 40));
                for ($k = 1; $k <= $boldPx; $k++) {
                    imagettftext($gd, $size, 0, $lx + $k, $by, $colorIdx, $fontFile, $line);
                }
            }
        }
    }

    /**
     * 合成斜体：把文字画到独立透明画布再水平错切，避免污染背景
     */
    private static function drawSheared(
        ImageInterface $canvas,
        ImageManager $manager,
        array $lines,
        string $fontFile,
        float $size,
        int $x,
        int $y,
        int $r,
        int $g,
        int $b,
        int $a,
        string $align,
        string $valign,
        string $textAlign,
        int $lineH,
        int $boxW,
        int $blockH,
        float $asc,
        array $box
    ): void {
        $shear = 0.22;
        $pad = 6;
        $shift = (int)ceil($shear * $blockH);
        $cw = $boxW + $shift + $pad * 2;
        $ch = $blockH + $pad * 2;

        $tmp = imagecreatetruecolor($cw, $ch);
        imagealphablending($tmp, false);
        imagesavealpha($tmp, true);
        imagefilledrectangle($tmp, 0, 0, $cw, $ch, imagecolorallocatealpha($tmp, 0, 0, 0, 127));
        imagealphablending($tmp, true);
        $colorIdx = imagecolorallocatealpha($tmp, $r, $g, $b, $a);

        foreach ($lines as $i => $line) {
            if ($line === '') {
                continue;
            }
            $lw = self::lineWidth($line, $size, $fontFile);
            $relX = match ($textAlign) {
                'center' => (int)(($boxW - $lw) / 2),
                'right' => $boxW - (int)$lw,
                default => 0,
            };
            imagettftext($tmp, $size, 0, $pad + $relX, $pad + (int)$asc + $i * $lineH, $colorIdx, $fontFile, $line);
        }

        $out = imagecreatetruecolor($cw, $ch);
        imagealphablending($out, false);
        imagesavealpha($out, true);
        imagefilledrectangle($out, 0, 0, $cw, $ch, imagecolorallocatealpha($out, 0, 0, 0, 127));
        for ($row = 0; $row < $ch; $row++) {
            $dx = (int)round($shear * ($ch - 1 - $row));
            imagecopy($out, $tmp, $dx, $row, 0, $row, $cw, 1);
        }

        $sheared = $manager->read($out);

        // 相对画布定位：水平按含错切位移的视觉宽度计算
        [$x0, $blockTop] = self::layoutPos($align, $valign, $x, $y, $boxW + $shift, $blockH, $box);
        $canvas->place($sheared, 'top-left', $x0 - $pad, $blockTop - $pad);
    }

    private static function firstInkLine(array $lines): string
    {
        foreach ($lines as $line) {
            if ($line !== '') {
                return $line;
            }
        }
        return '中';
    }

    private static function blockWidth(array $lines, float $size, string $fontFile): float
    {
        $max = 0.0;
        foreach ($lines as $line) {
            $max = max($max, self::lineWidth($line, $size, $fontFile));
        }
        return $max;
    }

    private static function lineWidth(string $s, float $size, string $font): float
    {
        if ($s === '') {
            return 0.0;
        }
        $box = imagettfbbox($size, 0, $font, $s);
        if ($box === false) {
            throw new RuntimeException('字体测量失败，请检查字体文件是否可用: ' . $font);
        }
        return max($box[0], $box[2], $box[4], $box[6]) - min($box[0], $box[2], $box[4], $box[6]);
    }

    /**
     * @return array{0:float,1:float} [基线以上高度, 基线以下高度]
     */
    private static function ascDesc(string $s, float $size, string $font): array
    {
        $box = imagettfbbox($size, 0, $font, $s);
        if ($box === false) {
            throw new RuntimeException('字体测量失败，请检查字体文件是否可用: ' . $font);
        }
        $top = min($box[5], $box[7]);
        $bottom = max($box[1], $box[3]);
        return [abs($top), abs($bottom)];
    }

    /**
     * 按最大宽度断行：中文逐字断行，连续英文/数字/符号单词整体换行
     */
    private static function wrap(string $text, float $size, string $font, int $maxWidth): string
    {
        $out = [];
        foreach (preg_split('/\n/u', $text) as $line) {
            $out[] = self::wrapLine((string)$line, $size, $font, $maxWidth);
        }
        return implode("\n", $out);
    }

    private static function wrapLine(string $line, float $size, string $font, int $maxWidth): string
    {
        if ($line === '') {
            return '';
        }
        // 连续 ASCII 词（含 URL 常用字符）整体断行，其余按字形（\X 字素簇）
        preg_match_all('/[A-Za-z0-9_@#%&\-\.\+\/:=\?!,;\(\)\[\]"\'~\*]+|\s+|\X/u', $line, $matches);
        $tokens = $matches[0];

        $lines = [];
        $cur = '';
        foreach ($tokens as $t) {
            if ($cur !== '' && self::lineWidth($cur . $t, $size, $font) > $maxWidth) {
                $lines[] = $cur;
                $cur = $t;
            } else {
                $cur .= $t;
            }
            while (mb_strlen($cur, 'UTF-8') > 1 && self::lineWidth($cur, $size, $font) > $maxWidth) {
                $n = self::fitCount($cur, $size, $font, $maxWidth);
                $lines[] = mb_substr($cur, 0, $n, 'UTF-8');
                $cur = mb_substr($cur, $n, null, 'UTF-8');
            }
        }
        $lines[] = $cur;
        return implode("\n", $lines);
    }

    private static function fitCount(string $s, float $size, string $font, int $maxWidth): int
    {
        $len = mb_strlen($s, 'UTF-8');
        $lo = 1;
        $hi = $len;
        $best = 1;
        while ($lo <= $hi) {
            $mid = intdiv($lo + $hi, 2);
            $part = mb_substr($s, 0, $mid, 'UTF-8');
            if (self::lineWidth($part, $size, $font) <= $maxWidth) {
                $best = $mid;
                $lo = $mid + 1;
            } else {
                $hi = $mid - 1;
            }
        }
        return $best;
    }

    /**
     * 支持 #RGB / #RRGGBB / #RRGGBBAA
     * @return array{0:int,1:int,2:int,3:int} [R, G, B, GD alpha 0-127]
     */
    private static function parseColor(string $color): array
    {
        $hex = ltrim(trim($color), '#');
        if (preg_match('/^[0-9a-fA-F]{3}$/', $hex)) {
            $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }
        if (preg_match('/^[0-9a-fA-F]{6}$/', $hex)) {
            $hex .= 'FF';
        }
        if (!preg_match('/^[0-9a-fA-F]{8}$/', $hex)) {
            throw new RuntimeException("颜色格式不支持: {$color}（支持 #RGB/#RRGGBB/#RRGGBBAA）");
        }
        return [
            (int)hexdec(substr($hex, 0, 2)),
            (int)hexdec(substr($hex, 2, 2)),
            (int)hexdec(substr($hex, 4, 2)),
            (int)((255 - (int)hexdec(substr($hex, 6, 2))) / 2),
        ];
    }
}
