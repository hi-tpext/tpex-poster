<?php

namespace tpext\poster\common;

use tpext\common\ExtLoader;
use tpext\common\Module as BaseModule;

/*tpext_extension*/
class Module extends BaseModule
{
    protected $version = '1.1.1';

    protected $name = 'poster.engine';

    // 扩展静态资源目录（随扩展发布复制到 public/assets/posterengine/）
    protected $assets = 'assets';

    protected $tags = '模板,图片';

    protected $title = '海报引擎';

    protected $description = '配置式海报渲染引擎：图片/文字/二维码图层，支持变量替换、模板管理、在线可视化设计与渲染 API';

    protected $root = __DIR__ . '/../';

    /**
     * 绑定到 admin 应用的控制器，URL 形如 /admin/poster/index
     */
    protected $modules = [
        'admin' => ['poster'],
    ];

    protected $menus = [
        [
            'title' => '海报引擎',
            'url' => '#',
            'icon' => 'mdi mdi-image-area',
            'children' => [
                ['title' => '海报模板', 'url' => '/admin/poster/index', 'icon' => 'mdi mdi-view-dashboard', 'sort' => 1],
            ],
        ],
    ];

    public function loaded()
    {
        return $this;
    }
}
