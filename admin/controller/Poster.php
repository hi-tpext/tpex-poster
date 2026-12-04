<?php

namespace tpext\poster\admin\controller;

use tpext\poster\admin\model\PosterTemplate;
use tpext\poster\service\PosterRenderer;
use InvalidArgumentException;
use RuntimeException;
use think\Controller;
use think\Response;
use tpext\builder\traits\HasBuilder;
use function json;
use function response;

/**
 * 海报模板管理
 * @title 海报模板
 */
class Poster extends Controller
{
    use HasBuilder;

    protected function initialize()
    {
        $this->dataModel = new PosterTemplate;
        $this->pageTitle = '海报模板';

        $this->postAllowFields = ['name', 'code', 'sort', 'enable'];
    }

    /**
     * @param int $isEdit 0=新增, 1=编辑, 2=查看
     * @param array $data
     */
    protected function buildForm($isEdit, &$data = [])
    {
        $form = $this->form;
        if ($isEdit > 0) {
            $form->show('id', 'ID')->readonly();
        }
        $form->hidden('id');

        $form->text('name', '模板名称')->required()->maxlength(50);
        $form->text('code', '模板编码')->required()->maxlength(30)->help('字母/数字/下划线，API 调用标识，全局唯一');
        $form->number('width', '画布宽度')->default(750)->min(1)->max(10000)->required();
        $form->number('height', '画布高度')->default(1334)->min(1)->max(10000)->required();
        $form->radio('format', '输出格式')->options(['png' => 'PNG', 'jpg' => 'JPG', 'webp' => 'WEBP'])->default('png');
        $form->number('quality', '输出质量')->default(90)->min(10)->max(100)->help('jpg/webp 有效');
        $form->textarea('config', '图层配置(JSON)')->rows(14)->required()
            ->help('结构见 tpext\poster\service\PosterRenderer 注释：background + layers[image/text/qrcode]，变量用 {$var|default="xx"} 模板语法');
        $form->textarea('remark', '备注')->rows(3)->maxlength(255);
        $form->number('sort', '排序号')->default(0);
        $form->radio('enable', '状态')->options([1 => '启用', 0 => '停用'])->default(1);
    }

    protected function buildTable()
    {
        $table = $this->table;
        $table->show('id', 'ID');
        $table->text('name', '名称')->autoPost();
        $table->text('code', '编码')->autoPost('', true);
        $table->show('width', '宽度');
        $table->show('height', '高度');
        $table->show('format', '格式');
        $table->text('sort', '排序号')->autoPost('', true);
        $table->switchBtn('enable', '启用')->default(1)->autoPost();
        $table->show('create_time', '创建时间');

        $table->getActionbar()
            ->btnLink('editor', (string)url('editor', ['id' => '__data.pk__']), '设计', 'btn-success', 'mdi-pencil', 'target="_blank"')
            ->btnLink('preview', (string)url('preview', ['id' => '__data.pk__']), '预览', 'btn-info', 'mdi-image', 'target="_blank"')
            ->btnEdit()
            ->btnDelete();

        $table->getToolbar()
            ->btnAdd()
            ->btnDelete();
    }

    protected function buildSearch()
    {
        $search = $this->search;
        $search->text('name', '名称', 3)->maxlength(50);
        $search->text('code', '编码', 3)->maxlength(30);
    }

    protected function save($id = 0)
    {
        $data = request()->only(['name', 'code', 'width', 'height', 'format', 'quality', 'config', 'remark', 'sort', 'enable']);

        $config = json_decode((string)($data['config'] ?? ''), true);
        if (!is_array($config)) {
            $this->error('图层配置必须是合法的 JSON');
        }

        $code = trim((string)($data['code'] ?? ''));
        if (!preg_match('/^[A-Za-z][A-Za-z0-9_\-]{1,29}$/', $code)) {
            $this->error('模板编码必须以字母开头的 2-30 位字母/数字/下划线/中划线');
        }

        $exists = PosterTemplate::where('code', $code);
        if ($id > 0) {
            $exists = $exists->where('id', '<>', $id);
        }
        if ($exists->find()) {
            $this->error('模板编码已存在: ' . $code);
        }

        return $this->doSave($id, $data);
    }

    /**
     * 按模板配置渲染预览（不带渲染数据，变量取配置 default，缺省图层跳过）
     * @title 模板预览
     */
    public function preview(): Response
    {
        $id = (int)input('id', 0);
        $tpl = PosterTemplate::where('id', $id)->find();
        if (!$tpl) {
            return json(['code' => 404, 'msg' => '模板不存在'], 404);
        }

        try {
            $config = PosterRenderer::configFromTemplate($tpl);
            $result = (new PosterRenderer())->render($config, []);
        } catch (InvalidArgumentException | RuntimeException $e) {
            return json(['code' => 400, 'msg' => $e->getMessage()], 400);
        } catch (\Throwable $e) {
            return json(['code' => 500, 'msg' => '渲染失败: ' . $e->getMessage()], 500);
        }

        return response($result['binary'], 200, ['Content-Type' => $result['mime']]);
    }

    /**
     * 可视化在线设计器（画布拖拽 + 图层管理 + 属性编辑 + JSON 源码）
     * @title 在线设计
     */
    public function editor()
    {
        $id = (int)input('id', 0);
        $tpl = PosterTemplate::where('id', $id)->find();
        if (!$tpl) {
            $this->error('模板不存在');
        }

        $builder = $this->builder('海报模板', '在线设计');

        $config = $this->effectiveConfig($tpl);

        $token = $builder->getCsrfToken();

        $boot = [
            'id' => (int)$tpl['id'],
            'name' => (string)$tpl['name'],
            'code' => (string)$tpl['code'],
            'config' => $config,
            'token' => $token,
            'urls' => [
                'save' => (string)url('saveDesign'),
                'render' => (string)url('renderPreview'),
                // 扩展发布后的静态资源目录（与 tpextbuilder 的 /assets/tpextbuilder/ 惯例一致）
                'assetsUrl' => '/assets/posterengine/',
                // 复用 tpextbuilder 上传接口（utype=dropzone 返回 {status:200, picurl}）与附件选择页
                'upload' => (string)url('/admin/upload/upfiles', ['utype' => 'dropzone', 'token' => $token, 'driver' => '', 'is_rand_name' => 'y']),
                'choose' => (string)url('/admin/attachment/index'),
            ],
        ];

        // 随页面内容输出引导数据（JSON_HEX_* 防 </script> 断开；模板中以 {$bootJson|raw} 原样输出，避免转义破坏 JSON）
        $bootJson = json_encode($boot, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);

        $builder->fetch('', ['bootJson' => $bootJson]);

        // 静态资源经扩展发布流程复制到 public/assets/posterengine/（扩展安装/更新时自动发布），版本号由 builder 统一管理
        $builder->addCss('/assets/posterengine/editor.css');
        $builder->addJs('/assets/posterengine/editor.js');

        return $builder;
    }

    /**
     * 保存设计器提交的配置：config JSON 整体入库，并同步画布列
     * @title 保存设计
     */
    public function saveDesign(): Response
    {
        $token = session('_csrf_token_');
        if (empty($token) || $token != input('__token__')) {
            return json(['code' => 403, 'msg' => 'token error'], 403);
        }

        $id = (int)input('id', 0);
        $tpl = PosterTemplate::where('id', $id)->find();
        if (!$tpl) {
            return json(['code' => 404, 'msg' => '模板不存在'], 404);
        }

        $config = json_decode((string)input('config', ''), true);
        $err = $this->validateConfig($config);
        if ($err !== '') {
            return json(['code' => 400, 'msg' => $err], 400);
        }

        $tpl['config'] = json_encode($config, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $tpl['width'] = (int)$config['width'];
        $tpl['height'] = (int)$config['height'];
        $tpl['format'] = (string)$config['format'];
        $tpl['quality'] = (int)$config['quality'];

        if (!$tpl->save()) {
            return json(['code' => 500, 'msg' => '保存失败'], 500);
        }

        return json(['code' => 0, 'msg' => '保存成功']);
    }

    /**
     * 用编辑器当前（未保存）配置即时渲染，支持携带变量试填数据，返回图片二进制
     * @title 渲染预览
     */
    public function renderPreview(): Response
    {
        $token = session('_csrf_token_');
        if (empty($token) || $token != input('__token__')) {
            return json(['code' => 403, 'msg' => 'token error'], 403);
        }

        $config = json_decode((string)input('config', ''), true);
        $err = $this->validateConfig($config);
        if ($err !== '') {
            return json(['code' => 400, 'msg' => $err], 400);
        }

        $data = json_decode((string)input('data', ''), true);

        try {
            $result = (new PosterRenderer())->render($config, is_array($data) ? $data : []);
        } catch (InvalidArgumentException | RuntimeException $e) {
            return json(['code' => 400, 'msg' => $e->getMessage()], 400);
        } catch (\Throwable $e) {
            return json(['code' => 500, 'msg' => '渲染失败: ' . $e->getMessage()], 500);
        }

        return response($result['binary'], 200, ['Content-Type' => $result['mime']]);
    }

    /**
     * 模板行合成的有效配置（config JSON 优先，宽高/格式/质量用模板列兜底），供设计器编辑
     */
    protected function effectiveConfig(array|\ArrayAccess $tpl): array
    {
        try {
            $config = PosterRenderer::configFromTemplate($tpl);
        } catch (RuntimeException $e) {
            // config 不是合法 JSON：用模板列兜底，让设计器可以重新搭建
            $config = [];
        }

        $config['width'] = (int)($config['width'] ?? ($tpl['width'] ?? 0) ?: 750);
        $config['height'] = (int)($config['height'] ?? ($tpl['height'] ?? 0) ?: 1334);
        $config['format'] = (string)($config['format'] ?? $tpl['format'] ?? 'png');
        $config['quality'] = (int)($config['quality'] ?? $tpl['quality'] ?? 90);
        if (!isset($config['layers']) || !is_array($config['layers'])) {
            $config['layers'] = [];
        }

        return $config;
    }

    /**
     * 设计器提交配置的基础校验，返回错误信息（空串表示通过）
     */
    protected function validateConfig(mixed $config): string
    {
        if (!is_array($config)) {
            return '配置必须是合法的 JSON';
        }

        $w = (int)($config['width'] ?? 0);
        $h = (int)($config['height'] ?? 0);
        if ($w < 1 || $w > 10000 || $h < 1 || $h > 10000) {
            return '画布尺寸 width/height 必须在 1-10000 之间';
        }

        if (!in_array((string)($config['format'] ?? 'png'), ['png', 'jpg', 'webp'], true)) {
            return '输出格式仅支持 png/jpg/webp';
        }

        $quality = (int)($config['quality'] ?? 90);
        if ($quality < 10 || $quality > 100) {
            return '输出质量必须在 10-100 之间';
        }

        $layers = $config['layers'] ?? [];
        if (!is_array($layers)) {
            return 'layers 必须是数组';
        }

        foreach ($layers as $i => $layer) {
            if (!is_array($layer)) {
                return "layers[{$i}] 必须是对象";
            }
            $type = (string)($layer['type'] ?? '');
            if (!in_array($type, ['image', 'text', 'qrcode'], true)) {
                return "layers[{$i}].type 不支持: {$type}（支持 image/text/qrcode）";
            }
        }

        return '';
    }
}
