<?php
declare(strict_types=1);

namespace tpext\poster\service;

use Intervention\Image\ImageManager;
use Intervention\Image\Interfaces\ImageInterface;
use RuntimeException;

/**
 * 图层图片来源加载：本地路径 / 远程 URL（不支持 base64 data URI）
 */
class ImageLoader
{
    public static function load(ImageManager $manager, mixed $src): ImageInterface
    {
        if (!is_string($src) || trim($src) === '') {
            throw new RuntimeException('图片源为空，请检查图层 src 配置');
        }
        $src = trim($src);

        if (str_starts_with($src, 'data:')) {
            throw new RuntimeException('不支持 base64（data URI）图片源，请使用文件路径或 URL: ' . mb_substr($src, 0, 40) . '…');
        }

        if (preg_match('#^https?://#i', $src)) {
            return $manager->read(self::fetchUrl($src));
        }

        if (is_file($src)) {
            return $manager->read($src);
        }

        // 相对路径按 public 目录解析
        $alt = public_path() . ltrim(str_replace('\\', '/', $src), '/');
        if (is_file($alt)) {
            return $manager->read($alt);
        }

        throw new RuntimeException('图片文件不存在: ' . $src);
    }

    private static function fetchUrl(string $url): string
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_USERAGENT => 'poster-engine/1.0',
        ]);
        $data = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        // PHP 8.0 起 curl 句柄由 GC 自动释放，curl_close 已无效果（PHP 8.5 弃用）

        if ($data === false || $data === '' || $code >= 400) {
            throw new RuntimeException("远程图片获取失败: {$url} (HTTP {$code} {$err})");
        }

        return (string)$data;
    }
}
