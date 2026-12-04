<?php
declare(strict_types=1);

namespace tpext\poster\service;

use tpext\poster\common\Module;

/**
 * 字体解析：字族名 + 粗斜体标记 → 具体字体文件
 *
 * 字体目录、默认字族可在后台扩展配置中修改；字族变体映射为内置默认。
 * 返回 [文件路径|null, 是否有真实粗体变体, 是否有真实斜体变体]，
 * 缺失的变体由 TextRenderer 用合成方式（描边加厚 / 错切）补足。
 */
class FontResolver
{
    /**
     * 内置字族映射：变体 => font_dir 下的文件名（或绝对路径）
     */
    protected static array $families = [
        'yahei' => [
            'regular' => 'msyh.ttc',
            'bold'    => 'msyhbd.ttc',
            'italic'  => null,
        ],
        'simhei' => [
            'regular' => 'simhei.ttf',
            'bold'    => 'simhei.ttf',
        ],
        'simkai' => [
            'regular' => 'simkai.ttf',
        ],
        'simsun' => [
            'regular' => 'simsun.ttc',
            'bold'    => 'simsun.ttc',
        ],
        'dengxian' => [
            'regular' => 'Deng.ttf',
            'bold'    => 'Dengb.ttf',
        ],
        'arial' => [
            'regular'     => 'arial.ttf',
            'bold'        => 'arialbd.ttf',
            'italic'      => 'ariali.ttf',
            'bold_italic' => 'arialbi.ttf',
        ],
        'times' => [
            'regular'     => 'times.ttf',
            'bold'        => 'timesbd.ttf',
            'italic'      => 'timesi.ttf',
            'bold_italic' => 'timesbi.ttf',
        ],
    ];

    /**
     * @return array{0:?string,1:bool,2:bool}
     */
    public static function resolve(?string $font, bool $bold, bool $italic): array
    {
        $dir = self::normalizeDir((string)Module::config('font_dir', 'C:\\Windows\\Fonts'));
        $default = (string)Module::config('default_font', 'yahei');
        $key = ($font !== null && $font !== '') ? $font : $default;

        $realBold = false;
        $realItalic = false;
        $path = null;

        if ($key !== '' && isset(self::$families[$key])) {
            $f = self::$families[$key];
            $variant = null;
            if ($bold && $italic && !empty($f['bold_italic'])) {
                $variant = $f['bold_italic'];
            } elseif ($bold && !empty($f['bold'])) {
                $variant = $f['bold'];
            } elseif ($italic && !empty($f['italic'])) {
                $variant = $f['italic'];
            }
            if ($variant === null) {
                $variant = $f['regular'] ?? null;
            }
            $realBold = $bold && !empty($f['bold']);
            $realItalic = $italic && (!empty($f['italic']) || !empty($f['bold_italic']));
            if ($variant !== null) {
                $path = self::toPath((string)$variant, $dir);
            }
        } elseif ($key !== '') {
            // 直接给字体文件名或绝对路径
            if (is_file($key)) {
                $path = $key;
            } elseif ($dir !== '' && is_file($dir . DIRECTORY_SEPARATOR . $key)) {
                $path = $dir . DIRECTORY_SEPARATOR . $key;
            } else {
                // 找不到指定字体，回退默认字族
                [$path, $realBold, $realItalic] = self::fromFamily(self::$families[$default] ?? [], $dir, $bold, $italic);
            }
        } else {
            [$path, $realBold, $realItalic] = self::fromFamily(self::$families[$default] ?? [], $dir, $bold, $italic);
        }

        if ($path !== null && !is_file($path)) {
            $path = null;
        }

        return [$path, $realBold, $realItalic];
    }

    private static function fromFamily(array $f, string $dir, bool $bold, bool $italic): array
    {
        $path = null;
        $variant = null;
        if ($bold && !empty($f['bold'])) {
            $variant = $f['bold'];
        } elseif ($italic && !empty($f['italic'])) {
            $variant = $f['italic'];
        }
        if ($variant === null) {
            $variant = $f['regular'] ?? null;
        }
        if ($variant !== null) {
            $path = self::toPath((string)$variant, $dir);
        }
        return [$path, $bold && !empty($f['bold']), $italic && !empty($f['italic'])];
    }

    private static function toPath(string $file, string $dir): string
    {
        if (is_file($file)) {
            return $file;
        }
        return $dir !== '' ? $dir . DIRECTORY_SEPARATOR . $file : $file;
    }

    /**
     * 字体目录归一化：以 / 或盘符（如 C:）开头视为绝对路径原样使用；
     * 其它视为相对网站根目录（think 项目根）的路径，如 public/fonts
     */
    public static function normalizeDir(string $dir): string
    {
        $dir = trim($dir);
        if ($dir === '') {
            return '';
        }
        $isAbsolute = $dir[0] === '/' || $dir[0] === '\\' || (bool)preg_match('/^[A-Za-z]:/', $dir);
        if (!$isAbsolute) {
            $dir = str_replace('/', DIRECTORY_SEPARATOR, $dir);
            $dir = app()->getRootPath() . $dir;
        }
        return rtrim($dir, '\\/');
    }
}
