<?php
declare(strict_types=1);

namespace tpext\poster\service;

use chillerlan\QRCode\QRCode;
use chillerlan\QRCode\QROptions;
use Intervention\Image\ImageManager;
use Intervention\Image\Interfaces\ImageInterface;
use tpext\poster\common\Module;
use RuntimeException;

class QrRenderer
{
    public static function make(ImageManager $manager, string $content, int $size, array $opts = []): ImageInterface
    {
        $ecc = strtoupper((string)($opts['ecc'] ?? ''));
        $ecc = in_array($ecc, ['L', 'M', 'Q', 'H'], true) ? $ecc : (string)Module::config('qr_ecc', 'M');
        $eccConst = QRCode::class . '::ECC_' . $ecc;
        if (!defined($eccConst)) {
            throw new RuntimeException("二维码容错等级不支持: {$ecc}");
        }

        $margin = (int)($opts['margin'] ?? Module::config('qr_margin', 2));

        $options = new QROptions([
            'outputType' => QRCode::OUTPUT_IMAGE_PNG,
            'eccLevel' => constant($eccConst),
            'scale' => 12,
            'imageBase64' => false,
            'imageTransparent' => false,
            'addQuietzone' => true,
            'quietzoneSize' => max(0, min($margin, 10)),
        ]);

        $png = (new QRCode($options))->render($content);
        if (!is_string($png) || $png === '') {
            throw new RuntimeException('二维码生成失败');
        }

        $img = $manager->read($png);
        if ($img->width() !== $size || $img->height() !== $size) {
            $img->resize($size, $size);
        }
        return $img;
    }
}
