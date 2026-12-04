<?php

use tpext\builder\common\Form;

return [
    // 字体搜索目录
    'font_dir' => 'C:\\Windows\\Fonts',

    // 未指定 font 图层属性时使用的默认字族（内置支持 yahei/simhei/simkai/simsun/dengxian/arial/times）
    'default_font' => 'yahei',

    // 二维码默认容错等级 L/M/Q/H
    'qr_ecc' => 'M',

    // 二维码默认静区（模块数，0-10）
    'qr_margin' => 2,

    '__config__' => function (Form $form, $data) {

        $form->text('font_dir', '字体目录')->help('以 / 或盘符（如 C:）开头为绝对路径；其它为相对网站根目录的路径，如 public/fonts');
        $form->text('default_font', '默认字体')->help('文字图层未指定 font 时使用，如 yahei/simhei/simkai/simsun/arial');
        $form->radio('qr_ecc', '二维码容错')->options(['L' => 'L-低', 'M' => 'M-中', 'Q' => 'Q-较高', 'H' => 'H-高'])->default('M');
        $form->number('qr_margin', '二维码静区')->default(2)->min(0)->max(10);
    },
];
