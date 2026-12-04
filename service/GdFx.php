<?php
declare(strict_types=1);

namespace tpext\poster\service;

use Intervention\Image\ImageManager;
use Intervention\Image\Interfaces\ImageInterface;

/**
 * 基于 GD 的像素级特效：圆角、错切（合成斜体）
 */
class GdFx
{
    /**
     * 圆角：仅在四个 r*r 的角落像素上做 alpha 渐变，代价极小
     */
    public static function rounded(ImageInterface $img, int $radius): ImageInterface
    {
        if ($radius <= 0) {
            return $img;
        }
        $gd = $img->core()->native();
        if (!($gd instanceof \GdImage)) {
            return $img;
        }
        $w = imagesx($gd);
        $h = imagesy($gd);
        $r = min($radius, intdiv($w, 2), intdiv($h, 2));
        if ($r < 1) {
            return $img;
        }

        imagealphablending($gd, false);
        imagesavealpha($gd, true);

        $corners = [
            [0, 0, $r, $r],                            // 左上
            [$w - $r, 0, $w - $r - 1, $r],             // 右上
            [0, $h - $r, $r, $h - $r - 1],             // 左下
            [$w - $r, $h - $r, $w - $r - 1, $h - $r - 1], // 右下
        ];

        foreach ($corners as [$x0, $y0, $cx, $cy]) {
            for ($py = $y0; $py <= $y0 + $r - 1; $py++) {
                for ($px = $x0; $px <= $x0 + $r - 1; $px++) {
                    $dx = $px - $cx;
                    $dy = $py - $cy;
                    $dist = sqrt($dx * $dx + $dy * $dy);
                    if ($dist <= $r - 0.5) {
                        continue; // 圆内，保留原始像素
                    }
                    $t = max(0.0, min(1.0, $dist - ($r - 0.5)));
                    $alpha = (int)round(127 * $t);
                    $idx = imagecolorat($gd, $px, $py);
                    $c = imagecolorsforindex($gd, $idx);
                    imagesetpixel($gd, $px, $py, imagecolorallocatealpha($gd, $c['red'], $c['green'], $c['blue'], $alpha));
                }
            }
        }

        imagealphablending($gd, true);
        return $img;
    }

    /**
     * 水平错切：顶部向右倾斜，用于合成斜体
     */
    public static function shear(ImageManager $manager, ImageInterface $img, float $factor): ImageInterface
    {
        $gd = $img->core()->native();
        if (!($gd instanceof \GdImage) || $factor <= 0) {
            return $img;
        }
        $w = imagesx($gd);
        $h = imagesy($gd);
        $shift = (int)ceil($factor * $h);
        if ($shift < 1) {
            return $img;
        }

        $out = imagecreatetruecolor($w + $shift, $h);
        imagealphablending($out, false);
        imagesavealpha($out, true);
        imagefilledrectangle($out, 0, 0, $w + $shift, $h, imagecolorallocatealpha($out, 0, 0, 0, 127));

        for ($y = 0; $y < $h; $y++) {
            $dx = (int)round($factor * ($h - 1 - $y));
            imagecopy($out, $gd, $dx, $y, 0, $y, $w, 1);
        }
        imagealphablending($out, true);

        return $manager->read($out);
    }
}
