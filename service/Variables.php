<?php
declare(strict_types=1);

namespace tpext\poster\service;

use tpext\think\View;

/**
 * 变量解析（think-template 语法）
 *
 * 配置里的值：
 *  - {$img}                → 从渲染数据取值，缺省输出空串
 *  - {$img|default="xx"}   → 变量缺省时用兜底值
 *  - {$user.name|default="匿名"} → 支持点语法与其它 think-template 修饰符
 *  - 不含花括号的字符串原样使用；默认关闭 htmlentities，URL 查询串不会被转义
 */
class Variables
{
    /** default 值中 ? 的占位符（think-template 会把标签内的 ? 误解析为三元表达式） */
    protected const QMARK = "\x1F";

    public static function resolve(mixed $value, array $data): mixed
    {
        // 不含花括号的字符串无需进模板引擎
        if (!is_string($value) || $value === '' || !str_contains($value, '{')) {
            return $value;
        }

        $tpl = new View(self::normalize($value), [], ['default_filter' => '']);

        $content = $tpl->assign($data)->isContent(true)->getContent();

        return str_contains($content, self::QMARK) ? str_replace(self::QMARK, '?', $content) : $content;
    }

    /**
     * 无修饰符的 {$var} 补 default，避免未定义变量产生 PHP 告警输出污染图片；
     * default 值中的 ? 用占位符暂存，渲染后再还原
     */
    protected static function normalize(string $text): string
    {
        $text = preg_replace_callback(
            '/\{\$[^}|]*\}/',
            static fn(array $m): string => str_replace('}', "|default=''}", $m[0]),
            $text
        );

        return (string)preg_replace_callback(
            '/(\|default\s*=\s*)([\'"])((?:(?!\2|\}).)*)\2/i',
            static fn(array $m): string => $m[1] . $m[2] . str_replace('?', self::QMARK, $m[3]) . $m[2],
            $text
        );
    }
}
