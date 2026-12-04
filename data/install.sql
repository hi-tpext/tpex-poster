CREATE TABLE IF NOT EXISTS `__PREFIX__poster_template` (
  `id` int unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `name` varchar(100) NOT NULL DEFAULT '' COMMENT '模板名称',
  `code` varchar(55) NOT NULL DEFAULT '' COMMENT '模板编码，唯一，用于 API 调用',
  `width` int unsigned NOT NULL DEFAULT '750' COMMENT '画布宽度',
  `height` int unsigned NOT NULL DEFAULT '1334' COMMENT '画布高度',
  `format` varchar(10) NOT NULL DEFAULT 'png' COMMENT '输出格式 png/jpg/webp',
  `quality` tinyint unsigned NOT NULL DEFAULT '90' COMMENT '输出质量 10-100',
  `config` text COMMENT '图层配置 JSON',
  `remark` varchar(255) NOT NULL DEFAULT '' COMMENT '备注',
  `sort` int unsigned NOT NULL DEFAULT '0' COMMENT '排序号',
  `enable` tinyint(1) unsigned NOT NULL DEFAULT '1' COMMENT '启用状态',
  `create_time` datetime NOT NULL DEFAULT '2020-01-01 00:00:00' COMMENT '添加时间',
  `update_time` datetime NOT NULL DEFAULT '2020-01-01 00:00:00' COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE INDEX(`code`)
) ENGINE=InnoDB AUTO_INCREMENT=1 DEFAULT CHARSET=utf8mb4 COMMENT='海报模板';

INSERT INTO `__PREFIX__poster_template` (`id`, `name`, `code`, `width`, `height`, `format`, `quality`, `config`, `remark`, `sort`, `enable`, `create_time`, `update_time`) VALUES 
(1, '内置演示模板', 'demo', 750, 1200, 'png', 90, '{"width":750,"height":1200,"background":"#f5f6f8","format":"png","quality":90,"layers":[{"type":"text","text":"低代码海报引擎","x":50,"y":100,"size":64,"color":"#1f2430","font":"yahei","bold":true},{"type":"text","text":"一次配置 · 处处出图","x":52,"y":204,"size":30,"color":"#8a94a6","font":"yahei"},{"type":"image","src":"/uploads/images/demo-avatar.png","x":50,"y":320,"width":120,"height":120,"radius":60},{"type":"text","text":"{$nickname|default=\'微信用户\'}","x":200,"y":345,"size":36,"color":"#222222","font":"yahei","bold":true},{"type":"text","text":"邀请你加入 {$team|default=\'小队\'} 小队","x":200,"y":400,"size":26,"color":"#888888","font":"yahei"},{"type":"text","text":"这是斜体示例：Italic via shear transform。支持中文断行与变量替换，全部由配置驱动生成，无需改动任何代码。","x":50,"y":520,"size":28,"color":"#555555","font":"yahei","italic":true,"max_width":650,"line_height":1.5},{"type":"qrcode","content":"{$link|default=\'https://example.com/join?code=88\'}","x":50,"y":800,"size":180,"margin":2},{"type":"text","text":"扫码查看详情","x":260,"y":875,"size":28,"color":"#666666","font":"simhei"},{"type":"text","text":"Powered by poster.engine","x":50,"y":1140,"size":20,"color":"#aaaaaa","font":"yahei"}]}', '安装时自动生成的演示模板', 0, 1, '2026-11-27 18:24:24', '2026-11-30 16:59:17');