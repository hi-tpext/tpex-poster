/**
 * 海报在线设计器（poster.engine）
 * 纯原生 JS：图层列表 + 画布拖拽 + 属性面板 + JSON 源码 + 服务端渲染预览/保存
 */
(function () {
    'use strict';

    var boot = window.PosterEditorBoot;
    if (!boot || !boot.config) {
        return;
    }

    var TYPE_NAMES = { text: '文字', image: '图片', qrcode: '二维码' };
    var FONT_MAP = {
        yahei: '"Microsoft YaHei", "微软雅黑", sans-serif',
        simhei: 'SimHei, "黑体", sans-serif',
        simkai: 'KaiTi, "楷体", serif',
        simsun: 'SimSun, "宋体", serif',
        dengxian: 'DengXian, "等线", sans-serif',
        arial: 'Arial, sans-serif',
        times: '"Times New Roman", Times, serif'
    };

    var state = {
        id: boot.id,
        config: boot.config,
        selected: -1,
        zoom: 0.6,
        dirty: false,
        sampleVars: {}   // 变量试填数据，仅内存，离开页面失效
    };

    function $(id) { return document.getElementById(id); }

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) { node.className = cls; }
        if (text !== undefined && text !== null) { node.textContent = text; }
        return node;
    }

    function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

    function debounce(fn, ms) {
        var timer = null;
        return function () {
            var args = arguments;
            var self = this;
            clearTimeout(timer);
            timer = setTimeout(function () { fn.apply(self, args); }, ms);
        };
    }

    function markDirty() {
        state.dirty = true;
        $('pe-dirty').style.display = 'inline-block';
        syncJsonSoon();
    }

    function intVal(v, def) {
        var n = parseInt(v, 10);
        return isNaN(n) ? def : n;
    }

    function numVal(v, def) {
        var n = parseFloat(v);
        return isNaN(n) ? def : n;
    }

    /** 变量值显示：字符串里的 TP 模板语法做近似还原（default 值或 [变量:名]） */
    function displayValue(v) {
        if (typeof v !== 'string') {
            return v === null || v === undefined ? '' : String(v);
        }
        return v.replace(/\{\$([\w.]+)(?:\|default\s*=\s*(["']?)([^}"']*)\2)?[^}]*\}/g, function (m, name, q, def) {
            return def ? def : '[变量:' + name + ']';
        });
    }

    /** 属性编辑框内容：对象值序列化为 JSON 便于编辑 */
    function editValue(v) {
        if (v && typeof v === 'object') {
            return JSON.stringify(v);
        }
        return v === null || v === undefined ? '' : String(v);
    }

    /** 编辑框内容还原：JSON 可解析则对象化，否则原字符串 */
    function parseEditValue(str) {
        var s = String(str || '');
        var t = s.replace(/^\s+|\s+$/g, '');
        if (t.charAt(0) === '{' && t.charAt(t.length - 1) === '}') {
            try {
                var parsed = JSON.parse(t);
                if (parsed && typeof parsed === 'object') {
                    return parsed;
                }
            } catch (e) { /* 非法 JSON 按普通字符串 */ }
        }
        return s;
    }

    function toast(msg, ok) {
        var t = $('pe-toast');
        t.textContent = msg;
        t.className = ok ? 'pe-ok' : 'pe-err';
        clearTimeout(t._timer);
        t._timer = setTimeout(function () { t.className = ''; }, 2400);
    }

    function layerTitle(layer) {
        if (layer.type === 'text') {
            var t = displayValue(layer.text).replace(/\s+/g, ' ');
            return t === '' ? '(空文本)' : (t.length > 42 ? t.slice(0, 42) + '…' : t);
        }
        if (layer.type === 'image') {
            var src = displayValue(layer.src);
            if (src === '') {
                return '(未设置图片)';
            }
            var short = src.length > 24 ? src.slice(0, 24) + '…' : src;
            return short + ' ' + intVal(layer.width, 0) + '×' + intVal(layer.height, 0);
        }
        var content = displayValue(layer.content);
        if (content === '') {
            return '(未设置内容)';
        }
        var c = content.length > 24 ? content.slice(0, 24) + '…' : content;
        return '二维码 ' + intVal(layer.size, 160) + 'px ' + c;
    }

    /* ================= 画布 ================= */

    function getZoom() {
        if (state.zoom === 'fit') {
            var center = $('pe-center');
            var availW = center.clientWidth - 48;
            var availH = center.clientHeight - 48;
            var w = state.config.width || 1;
            var h = state.config.height || 1;
            var z = Math.min(availW / w, availH / h, 2);
            // 对齐 5% 步进（向下取整，避免适配后超出可用区域）
            z = Math.floor(z * 20) / 20;
            return Math.max(0.05, z);
        }
        return state.zoom;
    }

    function setZoom(z) {
        if (z === 'fit') {
            state.zoom = 'fit';
        } else {
            state.zoom = Math.min(3, Math.max(0.05, z));
        }
        $('pe-zoom-val').value = Math.round(getZoom() * 100);
    }

    function renderCanvas() {
        var c = state.config;
        var zoom = getZoom();
        $('pe-zoom-val').value = Math.round(zoom * 100);

        var wrap = $('pe-canvas-wrap');
        wrap.style.width = Math.round(c.width * zoom) + 'px';
        wrap.style.height = Math.round(c.height * zoom) + 'px';

        var canvas = $('pe-canvas');
        canvas.style.width = c.width + 'px';
        canvas.style.height = c.height + 'px';
        canvas.style.transform = 'scale(' + zoom + ')';
        canvas.innerHTML = '';

        var bg = displayValue(c.background || '');
        if (bg !== '' && bg.charAt(0) === '#') {
            canvas.style.backgroundColor = bg;
        } else {
            canvas.style.backgroundColor = 'transparent';
        }
        if (bg !== '' && bg.charAt(0) !== '#') {
            canvas.appendChild(makeBgImg(bg));
        }
        var bgImg = displayValue(c.background_img || '');
        if (bgImg !== '') {
            canvas.appendChild(makeBgImg(bgImg));
        }

        // 安全区参考线（设置了 padding 时显示）
        if (intVal(c.padding_left, 0) || intVal(c.padding_top, 0) || intVal(c.padding_right, 0) || intVal(c.padding_bottom, 0)) {
            var padBox = contentBox();
            var guide = el('div');
            guide.title = '安全边距范围，元素不会超出该区域';
            guide.style.cssText = 'position:absolute;pointer-events:none;border:1px dashed rgba(245,159,0,.85);';
            guide.style.left = padBox.x + 'px';
            guide.style.top = padBox.y + 'px';
            guide.style.width = padBox.w + 'px';
            guide.style.height = padBox.h + 'px';
            canvas.appendChild(guide);
        }

        state.layerEls = [];
        (c.layers || []).forEach(function (layer, i) {
            var node = buildLayerEl(layer, i);
            state.layerEls[i] = node;
            canvas.appendChild(node);
            applyLayerLayout(node, layer);
        });
        bringSelectedToFront();
    }

    /** 编辑辅助：把当前选中图层节点临时置顶（仅影响画布叠放显示，不改 config 顺序与渲染结果） */
    function bringSelectedToFront() {
        var canvas = $('pe-canvas');
        (state.config.layers || []).forEach(function (layer, i) {
            var node = state.layerEls[i];
            if (node && i !== state.selected) {
                canvas.appendChild(node);
            }
        });
        if (state.selected >= 0 && state.layerEls[state.selected]) {
            canvas.appendChild(state.layerEls[state.selected]);
        }
    }

    function makeBgImg(src) {
        var img = document.createElement('img');
        img.src = src;
        img.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none;';
        return img;
    }

    /** 二维码占位图：真实二维码 SVG 静态文件（经扩展发布流程输出到 /assets/posterengine/） */
    function qrPlaceholderUrl() {
        return boot.urls.assetsUrl + 'qr-placeholder.svg';
    }

    /** 图片占位：山峦占位图 SVG（经扩展发布流程输出到 /assets/posterengine/） */
    function imgPlaceholderUrl() {
        return boot.urls.assetsUrl + 'img-placeholder.svg';
    }

    function imgPlaceholder(text) {
        var d = el('div', 'pe-placeholder');
        var img = document.createElement('img');
        img.src = imgPlaceholderUrl();
        img.draggable = false;
        img.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none;';
        // 铺满图层容器；占位图自带背景，去掉文字占位默认的虚线框与底色
        d.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;border:none;background:transparent;overflow:hidden;';
        d.appendChild(img);
        var tip = el('span', 'pe-placeholder-tip', text);
        d.appendChild(tip);
        return d;
    }

    function buildLayerEl(layer, index) {
        var box = el('div', 'pe-layer');
        box.dataset.index = String(index);
        if (index === state.selected) {
            box.classList.add('pe-selected');
        }

        var x = intVal(layer.x, 0);
        var y = intVal(layer.y, 0);
        box.style.left = x + 'px';
        box.style.top = y + 'px';

        var type = layer.type;

        if (type === 'image') {
            var w = intVal(layer.width, 0);
            var h = intVal(layer.height, 0);
            if (w > 0) { box.style.width = w + 'px'; }
            if (h > 0) { box.style.height = h + 'px'; }
            box.style.opacity = Math.max(0, Math.min(100, intVal(layer.opacity, 100))) / 100;
            var rawSrc = String(layer.src || '');
            var isVarSrc = rawSrc.indexOf('{$') !== -1;
            var src = displayValue(layer.src);
            if (src === '') {
                box.appendChild(imgPlaceholder('未设置 src'));
            } else if (isVarSrc && src.indexOf('[变量:') === 0) {
                // 变量无 default 兜底：不发起加载，直接显示变量占位
                box.appendChild(imgPlaceholder('变量图片\n渲染时按变量值显示'));
            } else {
                var img = document.createElement('img');
                img.src = src;
                img.style.cssText = 'display:block;pointer-events:none;';
                img.style.width = w > 0 ? w + 'px' : 'auto';
                img.style.height = h > 0 ? h + 'px' : 'auto';
                img.style.objectFit = (String(layer.fit || 'cover').toLowerCase() === 'stretch') ? 'fill' : 'cover';
                if (w > 0 && h > 0) {
                    img.style.width = w + 'px';
                    img.style.height = h + 'px';
                }
                var radius = intVal(layer.radius, 0);
                if (radius > 0) {
                    img.style.borderRadius = radius + 'px';
                }
                img.onerror = function () {
                    if (img.parentNode) {
                        img.parentNode.removeChild(img);
                    }
                    box.insertBefore(imgPlaceholder(isVarSrc ? '变量图片\n渲染时按变量值显示' : '加载失败'), box.firstChild);
                };
                img.onload = function () {
                    // 自动尺寸的图片加载完成后重新应用对齐
                    applyLayerLayout(box, layer);
                };
                box.appendChild(img);
            }
            box.appendChild(el('div', 'pe-resize'));
        } else if (type === 'qrcode') {
            var size = Math.max(8, intVal(layer.size, 160));
            box.style.width = size + 'px';
            box.style.height = size + 'px';
            box.style.opacity = Math.max(0, Math.min(100, intVal(layer.opacity, 100))) / 100;
            if (displayValue(layer.content) === '') {
                box.appendChild(makePlaceholder('二维码\n未设置 content'));
            } else {
                var qr = document.createElement('img');
                qr.src = qrPlaceholderUrl();
                qr.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
                box.appendChild(qr);
            }
            box.appendChild(el('div', 'pe-resize'));
        } else {
            // text
            var text = displayValue(layer.text);
            if (text === '') {
                box.appendChild(makePlaceholder('文字\n内容为空'));
            } else {
                var span = el('span', '', text);
                box.appendChild(span);
            }
            box.style.color = String(layer.color || '#333333');
            box.style.fontSize = Math.max(6, intVal(layer.size, 24)) + 'px';
            box.style.fontFamily = FONT_MAP[layer.font] || 'sans-serif';
            box.style.fontWeight = layer.bold ? '700' : '400';
            box.style.fontStyle = layer.italic ? 'italic' : 'normal';
            box.style.lineHeight = numVal(layer.line_height, 1.4);
            box.style.whiteSpace = 'pre-wrap';
            box.style.wordBreak = 'break-all';
            var mw = intVal(layer.max_width, 0);
            var align = String(layer.align || 'left').toLowerCase();
            var valign = String(layer.valign || 'top').toLowerCase();
            var textAlign = String(layer.text_align || 'left').toLowerCase();
            if (mw > 0) {
                box.style.width = mw + 'px';
            }
            // 框内行对齐独立于 align 块定位
            box.style.textAlign = textAlign;
            if (align !== 'left' || valign !== 'top') {
                box.style.display = 'inline-block';
            }
        }

        bindLayerEvents(box, index);
        return box;
    }

    function makePlaceholder(text) {
        var d = el('div', 'pe-placeholder', text);
        d.style.cssText = 'width:100%;height:100%;position:absolute;left:0;top:0;';
        d.style.whiteSpace = 'pre-line';
        return d;
    }

    /** 安全边距内容区（元素不能超出该区域） */
    function contentBox() {
        var c = state.config;
        var pl = intVal(c.padding_left, 0);
        var pt = intVal(c.padding_top, 0);
        var pr = intVal(c.padding_right, 0);
        var pb = intVal(c.padding_bottom, 0);
        return {
            x: pl,
            y: pt,
            w: Math.max(0, c.width - pl - pr),
            h: Math.max(0, c.height - pt - pb)
        };
    }

    function clamp(v, min, max) {
        return Math.max(min, Math.min(v, max));
    }

    /** 应用相对画布定位（纯渲染，不写回数据）：center/middle 忽略对应坐标；right/bottom 时 x/y 为与右边/底边（安全区边缘）的距离；所有定位钳制在安全区内 */
    function applyLayerLayout(node, layer) {
        var box = contentBox();
        var w = node.offsetWidth;
        var h = node.offsetHeight;
        var align = String(layer.align || 'left').toLowerCase();
        var valign = String(layer.valign || 'top').toLowerCase();
        var left;
        if (align === 'center') {
            left = Math.round(box.x + (box.w - w) / 2);
        } else if (align === 'right') {
            left = clamp(Math.round(box.x + box.w - w - Math.max(0, intVal(layer.x, 0))), box.x, Math.max(box.x, box.x + box.w - w));
        } else {
            left = clamp(intVal(layer.x, 0), box.x, Math.max(box.x, box.x + box.w - w));
        }
        var top;
        if (valign === 'middle') {
            top = Math.round(box.y + (box.h - h) / 2);
        } else if (valign === 'bottom') {
            top = clamp(Math.round(box.y + box.h - h - Math.max(0, intVal(layer.y, 0))), box.y, Math.max(box.y, box.y + box.h - h));
        } else {
            top = clamp(intVal(layer.y, 0), box.y, Math.max(box.y, box.y + box.h - h));
        }
        node.style.left = left + 'px';
        node.style.top = top + 'px';
    }

    function bindLayerEvents(box, index) {
        box.addEventListener('mousedown', function (e) {
            if (e.target.classList.contains('pe-resize')) {
                startResize(e, index);
                return;
            }
            if (e.button !== 0) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            select(index);
            var layer = state.config.layers[index];
            if (!layer) {
                return;
            }
            var zoom = getZoom();
            var startX = e.clientX;
            var startY = e.clientY;
            var origLeft = parseInt(box.style.left, 10) || 0;
            var origTop = parseInt(box.style.top, 10) || 0;
            var moved = false;

            function onMove(ev) {
                moved = true;
                var w = box.offsetWidth;
                var h = box.offsetHeight;
                var padBox = contentBox();
                var align = String(layer.align || 'left').toLowerCase();
                var valign = String(layer.valign || 'top').toLowerCase();
                // center/middle 锁定轴；其余模式（含右/底距离模式）随鼠标移动且钳制在安全区内
                var freeLeft = clamp(Math.round(origLeft + (ev.clientX - startX) / zoom), padBox.x, padBox.x + padBox.w - w);
                var freeTop = clamp(Math.round(origTop + (ev.clientY - startY) / zoom), padBox.y, padBox.y + padBox.h - h);
                var left = align === 'center' ? Math.round(padBox.x + (padBox.w - w) / 2) : freeLeft;
                var top = valign === 'middle' ? Math.round(padBox.y + (padBox.h - h) / 2) : freeTop;
                box.style.left = left + 'px';
                box.style.top = top + 'px';
            }
            function onUp() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                if (moved) {
                    var align = String(layer.align || 'left').toLowerCase();
                    var valign = String(layer.valign || 'top').toLowerCase();
                    var w = box.offsetWidth;
                    var h = box.offsetHeight;
                    var padBox = contentBox();
                    var left = Math.round(parseFloat(box.style.left) || 0);
                    var top = Math.round(parseFloat(box.style.top) || 0);
                    // left/top 存绝对坐标；right/bottom 存与右边/底边的距离
                    if (align === 'left') { layer.x = left; }
                    if (align === 'right') { layer.x = Math.max(0, padBox.x + padBox.w - w - left); }
                    if (valign === 'top') { layer.y = top; }
                    if (valign === 'bottom') { layer.y = Math.max(0, padBox.y + padBox.h - h - top); }
                    applyLayerLayout(box, layer);
                    markDirty();
                    syncLayerPanelPos(layer);
                }
            }
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });

        var resizeBtn = box.querySelector('.pe-resize');
        if (resizeBtn) {
            resizeBtn.addEventListener('mousedown', function (e) {
                e.preventDefault();
                e.stopPropagation();
                select(index);
                startResize(e, index);
            });
        }
    }

    function startResize(e, index) {
        var layer = state.config.layers[index];
        if (!layer) {
            return;
        }
        var zoom = getZoom();
        var startX = e.clientX;
        var startY = e.clientY;
        var box = state.layerEls[index];

        if (layer.type === 'qrcode') {
            var origSize = intVal(layer.size, 160);
            function onMoveQr(ev) {
                layer.size = Math.max(8, Math.round(origSize + (ev.clientX - startX) / zoom));
                box.style.width = layer.size + 'px';
                box.style.height = layer.size + 'px';
                applyLayerLayout(box, layer);
                syncLayerPanelPos(layer);
            }
            function onUpQr() {
                document.removeEventListener('mousemove', onMoveQr);
                document.removeEventListener('mouseup', onUpQr);
                markDirty();
                renderPanelLayer();
            }
            document.addEventListener('mousemove', onMoveQr);
            document.addEventListener('mouseup', onUpQr);
            return;
        }

        // image
        var origW = intVal(layer.width, box.offsetWidth);
        var origH = intVal(layer.height, box.offsetHeight);
        function onMoveImg(ev) {
            layer.width = Math.max(1, Math.round(origW + (ev.clientX - startX) / zoom));
            layer.height = Math.max(1, Math.round(origH + (ev.clientY - startY) / zoom));
            box.style.width = layer.width + 'px';
            box.style.height = layer.height + 'px';
            var img = box.querySelector('img');
            if (img && displayValue(layer.src) !== '') {
                img.style.width = layer.width + 'px';
                img.style.height = layer.height + 'px';
            }
            applyLayerLayout(box, layer);
            syncLayerPanelPos(layer);
        }
        function onUpImg() {
            document.removeEventListener('mousemove', onMoveImg);
            document.removeEventListener('mouseup', onUpImg);
            markDirty();
            renderPanelLayer();
            renderListSoon();
        }
        document.addEventListener('mousemove', onMoveImg);
        document.addEventListener('mouseup', onUpImg);
    }

    var syncJsonSoon = debounce(function () {
        var jsonArea = $('pe-json');
        if (document.activeElement !== jsonArea) {
            jsonArea.value = JSON.stringify(state.config, null, 2);
        }
    }, 200);

    function syncLayerPanelPos(layer) {
        if (state.selected < 0) {
            return;
        }
        var panel = $('pe-panel-layer');
        ['x', 'y', 'width', 'height', 'size'].forEach(function (key) {
            var input = panel.querySelector('[data-prop="' + key + '"]');
            if (input && !input.disabled && layer[key] !== undefined) {
                input.value = layer[key];
            }
        });
    }

    /* ================= 图层列表 ================= */

    function renderList() {
        var list = $('pe-layer-list');
        list.innerHTML = '';
        var layers = state.config.layers || [];

        if (layers.length === 0) {
            list.appendChild(el('li', 'pe-empty', '暂无图层，点击上方按钮添加'));
            return;
        }

        layers.forEach(function (layer, i) {
            var li = el('li');
            if (i === state.selected) {
                li.classList.add('pe-active');
            }
            li.title = (i + 1) + '. ' + layerTitle(layer);
            var main = el('span', 'pe-main');
            main.appendChild(el('span', 'pe-type t-' + layer.type, TYPE_NAMES[layer.type] || layer.type));
            main.appendChild(document.createTextNode((i + 1) + '. ' + layerTitle(layer)));
            li.appendChild(main);

            var btns = el('span', 'pe-btns');

            var up = el('button', 'pe-btn pe-btn-mini', '↑');
            up.type = 'button';
            up.title = '上移一层（越靠上越在底层）';
            up.addEventListener('click', function (e) {
                e.stopPropagation();
                if (i === 0) { return; }
                swapLayers(i, i - 1);
            });
            btns.appendChild(up);

            var down = el('button', 'pe-btn pe-btn-mini', '↓');
            down.type = 'button';
            down.title = '下移一层';
            down.addEventListener('click', function (e) {
                e.stopPropagation();
                if (i === layers.length - 1) { return; }
                swapLayers(i, i + 1);
            });
            btns.appendChild(down);

            var dup = el('button', 'pe-btn pe-btn-mini', '⧉');
            dup.type = 'button';
            dup.title = '复制图层';
            dup.addEventListener('click', function (e) {
                e.stopPropagation();
                var copy = clone(layer);
                copy.x = intVal(copy.x, 0) + 20;
                copy.y = intVal(copy.y, 0) + 20;
                layers.splice(i + 1, 0, copy);
                select(i + 1);
                markDirty();
                renderCanvas();
                renderList();
            });
            btns.appendChild(dup);

            var del = el('button', 'pe-btn pe-btn-mini pe-btn-danger', '×');
            del.type = 'button';
            del.title = '删除图层';
            del.addEventListener('click', function (e) {
                e.stopPropagation();
                layers.splice(i, 1);
                select(-1);
                markDirty();
                renderCanvas();
                renderList();
                renderPanelLayer();
            });
            btns.appendChild(del);

            li.appendChild(btns);

            li.addEventListener('mousedown', function () { select(i); });
            bindListDrag(li, i);
            list.appendChild(li);
        });
    }

    var renderListSoon = debounce(renderList, 200);

    /** 把图层 from 移动到插入位置 pos（0..n，按移动前数组坐标），并同步选中索引 */
    function moveLayerTo(from, pos) {
        var layers = state.config.layers;
        if (from < 0 || from >= layers.length) {
            return;
        }
        var sel = state.selected >= 0 ? layers[state.selected] : null;
        var item = layers.splice(from, 1)[0];
        if (from < pos) { pos--; }
        pos = Math.max(0, Math.min(pos, layers.length));
        layers.splice(pos, 0, item);
        if (sel) { state.selected = layers.indexOf(sel); }
        markDirty();
        renderCanvas();
        renderList();
    }

    function swapLayers(a, b) {
        moveLayerTo(a, a < b ? b + 1 : b);
    }

    /* ---- 列表拖动排序 ---- */

    var listDragFrom = -1;

    function clearDropMarks() {
        document.querySelectorAll('#pe-layer-list li').forEach(function (li) {
            li.classList.remove('pe-drop-before', 'pe-drop-after');
        });
    }

    function bindListDrag(li, i) {
        li.draggable = true;
        li.addEventListener('dragstart', function (e) {
            listDragFrom = i;
            li.classList.add('pe-dragging');
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', String(i)); } catch (err) { /* IE 兼容忽略 */ }
        });
        li.addEventListener('dragend', function () {
            listDragFrom = -1;
            li.classList.remove('pe-dragging');
            clearDropMarks();
        });
        li.addEventListener('dragover', function (e) {
            if (listDragFrom < 0) { return; }
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            var rect = li.getBoundingClientRect();
            var before = e.clientY < rect.top + rect.height / 2;
            li.classList.toggle('pe-drop-before', before);
            li.classList.toggle('pe-drop-after', !before);
        });
        li.addEventListener('dragleave', function () {
            li.classList.remove('pe-drop-before', 'pe-drop-after');
        });
        li.addEventListener('drop', function (e) {
            e.preventDefault();
            e.stopPropagation();
            var from = listDragFrom;
            li.classList.remove('pe-drop-before', 'pe-drop-after');
            if (from < 0 || from === i) { return; }
            var rect = li.getBoundingClientRect();
            var pos = e.clientY < rect.top + rect.height / 2 ? i : i + 1;
            moveLayerTo(from, pos);
        });
    }

    function select(index) {
        if (state.selected === index) {
            return;
        }
        state.selected = index;
        var items = $('pe-layer-list').querySelectorAll('li');
        items.forEach(function (li, i) {
            li.classList.toggle('pe-active', i === index);
        });
        state.layerEls.forEach(function (node, i) {
            if (node) {
                node.classList.toggle('pe-selected', i === index);
            }
        });
        // 选中图层临时置顶显示，便于查看与操作被遮挡的元素
        bringSelectedToFront();
        renderPanelLayer();
        if (index >= 0) {
            activateTab('layer');
        }
    }

    /* ================= 属性面板 ================= */

    function fieldRow(label, inner, hint) {
        var row = el('div', 'pe-form-row');
        var lab = el('label', '', label);
        if (hint) {
            var em = el('em', '', ' ' + hint);
            lab.appendChild(em);
        }
        row.appendChild(lab);
        row.appendChild(inner);
        return row;
    }

    function numInput(prop, min, max, step) {
        var input = document.createElement('input');
        input.type = 'number';
        input.dataset.prop = prop;
        if (min !== undefined) { input.min = String(min); }
        if (max !== undefined) { input.max = String(max); }
        if (step !== undefined) { input.step = String(step); }
        return input;
    }

    function colorRow(input) {
        var wrap = el('div', 'pe-inline');
        var picker = document.createElement('input');
        picker.type = 'color';
        picker.title = '取色器（支持 #RRGGBB）';
        picker.addEventListener('input', function () {
            input.value = picker.value;
            input.dispatchEvent(new Event('input'));
        });
        wrap.appendChild(input);
        wrap.appendChild(picker);
        return wrap;
    }

    function syncPicker(input, picker) {
        var v = String(input.value || '');
        if (/^#[0-9a-fA-F]{6}$/.test(v)) {
            picker.value = v;
        }
    }

    function refreshLayerSoon() {
        var index = state.selected;
        var layer = index >= 0 ? state.config.layers[index] : null;
        if (!layer) {
            renderCanvasSoon();
            return;
        }
        // 单层刷新：重建该层元素以应用全部样式
        var canvas = $('pe-canvas');
        var old = state.layerEls[index];
        var node = buildLayerEl(layer, index);
        state.layerEls[index] = node;
        if (old && old.parentNode) {
            canvas.replaceChild(node, old);
        } else {
            renderCanvasSoon();
            return;
        }
        applyLayerLayout(node, layer);
    }

    var renderCanvasSoon = debounce(renderCanvas, 120);

    function buildCanvasPanel() {
        var panel = $('pe-panel-canvas');
        panel.innerHTML = '';
        var c = state.config;

        panel.appendChild(el('div', 'pe-section-title', '画布尺寸'));

        var row2 = el('div', 'pe-row2');
        var wIn = numInput('width', 1, 10000);
        wIn.value = c.width;
        wIn.title = '输入完成（失焦/回车）后生效';
        // 尺寸在 change（失焦/回车）时才应用，避免输入中间值（如输入 800 先出现 8）触发渲染挤坏布局
        wIn.addEventListener('change', function () {
            c.width = Math.max(1, intVal(wIn.value, c.width));
            markDirty();
            renderCanvasSoon();
        });
        wIn.addEventListener('input', markDirty);
        row2.appendChild(fieldRow('宽度 px', wIn));

        var hIn = numInput('height', 1, 10000);
        hIn.value = c.height;
        hIn.title = '输入完成（失焦/回车）后生效';
        hIn.addEventListener('change', function () {
            c.height = Math.max(1, intVal(hIn.value, c.height));
            markDirty();
            renderCanvasSoon();
        });
        hIn.addEventListener('input', markDirty);
        row2.appendChild(fieldRow('高度 px', hIn));
        panel.appendChild(row2);

        // 安全边距
        panel.appendChild(el('div', 'pe-section-title', '安全边距 px（元素不能紧贴边缘）'));
        function padInput(key, label) {
            var input = numInput(key, 0, 10000);
            input.value = intVal(c[key], 0);
            input.title = '输入完成（失焦/回车）后生效';
            input.addEventListener('change', function () {
                c[key] = Math.max(0, intVal(input.value, intVal(c[key], 0)));
                markDirty();
                renderCanvasSoon();
            });
            input.addEventListener('input', markDirty);
            return fieldRow(label, input);
        }
        var rowPad1 = el('div', 'pe-row2');
        rowPad1.appendChild(padInput('padding_top', '上'));
        rowPad1.appendChild(padInput('padding_bottom', '下'));
        panel.appendChild(rowPad1);
        var rowPad2 = el('div', 'pe-row2');
        rowPad2.appendChild(padInput('padding_left', '左'));
        rowPad2.appendChild(padInput('padding_right', '右'));
        panel.appendChild(rowPad2);

        // background：颜色编码或图片源
        var bgIn = document.createElement('input');
        bgIn.type = 'text';
        bgIn.placeholder = '#ffffff 或图片地址/变量';
        bgIn.value = editValue(c.background || '');
        var bgWrap = colorRow(bgIn);
        syncPicker(bgIn, bgWrap.querySelector('input[type=color]'));
        bgIn.addEventListener('input', function () {
            c.background = parseEditValue(bgIn.value);
            markDirty();
            renderCanvasSoon();
        });
        panel.appendChild(fieldRow('背景色/图', bgWrap, '#开头为颜色，否则按图片铺满'));

        var bgImgIn = document.createElement('textarea');
        bgImgIn.rows = 2;
        bgImgIn.id = 'pe-bg-img-input';
        bgImgIn.placeholder = '背景图源（可选）：URL / 文件路径 / 变量 JSON';
        bgImgIn.value = editValue(c.background_img || '');
        var applyBgImg = function () {
            var v = parseEditValue(bgImgIn.value);
            if (typeof v === 'string' && /^data:/i.test(v.trim())) {
                toast('不支持 base64 图片，请上传图片或使用文件路径 / URL', false);
                return;
            }
            c.background_img = v;
            markDirty();
            renderCanvasSoon();
        };
        bgImgIn.addEventListener('input', applyBgImg);
        bgImgIn.addEventListener('change', applyBgImg);
        if (window.jQuery) {
            window.jQuery(bgImgIn).on('change.peBgImg', applyBgImg);
        }
        panel.appendChild(fieldRow('背景图', bgImgIn, '叠加在背景色之上'));
        panel.appendChild(buildSrcActionsRow(bgImgIn));

        panel.appendChild(el('div', 'pe-section-title', '输出'));

        var rowFmt = el('div', 'pe-row2');
        var fmtIn = document.createElement('select');
        [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WEBP']].forEach(function (op) {
            var opt = document.createElement('option');
            opt.value = op[0];
            opt.textContent = op[1];
            fmtIn.appendChild(opt);
        });
        fmtIn.value = String(c.format || 'png');
        fmtIn.addEventListener('change', function () {
            c.format = fmtIn.value;
            markDirty();
        });
        rowFmt.appendChild(fieldRow('格式', fmtIn));

        var qIn = numInput('quality', 10, 100);
        qIn.value = c.quality !== undefined ? c.quality : 90;
        qIn.addEventListener('input', function () {
            c.quality = Math.max(10, Math.min(100, intVal(qIn.value, 90)));
            markDirty();
        });
        rowFmt.appendChild(fieldRow('质量', qIn, 'jpg/webp'));
        panel.appendChild(rowFmt);

        var rowOut = el('div', 'pe-row2');
        var owIn = numInput('output_width', 0, 10000);
        owIn.value = c.output_width !== undefined && c.output_width !== null ? c.output_width : '';
        owIn.placeholder = '不缩放';
        owIn.addEventListener('input', function () {
            c.output_width = owIn.value === '' ? undefined : Math.max(0, intVal(owIn.value, 0));
            markDirty();
        });
        rowOut.appendChild(fieldRow('输出宽', owIn));

        var ohIn = numInput('output_height', 0, 10000);
        ohIn.value = c.output_height !== undefined && c.output_height !== null ? c.output_height : '';
        ohIn.placeholder = '不缩放';
        ohIn.addEventListener('input', function () {
            c.output_height = ohIn.value === '' ? undefined : Math.max(0, intVal(ohIn.value, 0));
            markDirty();
        });
        rowOut.appendChild(fieldRow('输出高', ohIn));
        panel.appendChild(rowOut);

        panel.appendChild(el('div', 'pe-tip-inline', '只给输出宽/高一边时等比缩放。'));
    }

    function buildLayerPanel() {
        var panel = $('pe-panel-layer');
        panel.innerHTML = '';

        if (state.selected < 0) {
            panel.appendChild(el('div', 'pe-empty-tip', '未选中图层\n请在左侧列表点击，或直接点击画布元素'.replace('\n', ' ')));
            return;
        }

        var layer = state.config.layers[state.selected];
        if (!layer) {
            state.selected = -1;
            buildLayerPanel();
            return;
        }

        var head = el('div', 'pe-layer-head');
        head.appendChild(el('span', 'pe-type-badge', TYPE_NAMES[layer.type] || layer.type));
        var delBtn = el('button', 'pe-btn pe-btn-danger pe-btn-mini', '删除图层');
        delBtn.type = 'button';
        delBtn.addEventListener('click', function () {
            state.config.layers.splice(state.selected, 1);
            select(-1);
            markDirty();
            renderCanvas();
            renderList();
            buildLayerPanel();
        });
        head.appendChild(delBtn);
        panel.appendChild(head);

        /* ---- 位置与对齐（水平：align+X，垂直：valign+Y；启用对齐后对应轴输入禁用） ---- */
        panel.appendChild(buildAxisRow(layer, 'h'));
        panel.appendChild(buildAxisRow(layer, 'v'));

        /* ---- 类型字段 ---- */
        if (layer.type === 'image') {
            var srcIn = document.createElement('textarea');
            srcIn.rows = 3;
            srcIn.id = 'pe-src-input';
            srcIn.placeholder = '图片源：URL / 文件路径 / {$img|default="xx"}';
            srcIn.value = editValue(layer.src);
            var applySrc = function () {
                var v = parseEditValue(srcIn.value);
                if (typeof v === 'string' && /^data:/i.test(v.trim())) {
                    toast('不支持 base64 图片，请上传图片或使用文件路径 / URL', false);
                    return;
                }
                layer.src = v;
                markDirty();
                refreshLayerSoon();
            };
            srcIn.addEventListener('input', applySrc);
            srcIn.addEventListener('change', applySrc);
            // 附件选择弹窗回填用 jQuery .trigger('change')，只走 jQuery 事件系统，需用 jQuery 绑定才能收到
            if (window.jQuery) {
                window.jQuery(srcIn).on('change.peSrc', applySrc);
            }
            panel.appendChild(fieldRow('图片源 src', srcIn));
            panel.appendChild(buildSrcActionsRow(srcIn));

            var rowWh = el('div', 'pe-row2');
            var wIn = numInput('width', 0, 10000);
            wIn.value = layer.width !== undefined && layer.width !== null ? layer.width : '';
            wIn.placeholder = '自动';
            bindNum(wIn, layer, 'width', 0);
            rowWh.appendChild(fieldRow('宽度', wIn));
            var hIn = numInput('height', 0, 10000);
            hIn.value = layer.height !== undefined && layer.height !== null ? layer.height : '';
            hIn.placeholder = '自动';
            bindNum(hIn, layer, 'height', 0);
            rowWh.appendChild(fieldRow('高度', hIn));
            panel.appendChild(rowWh);

            var rowFit = el('div', 'pe-row2');
            var fitIn = document.createElement('select');
            fitIn.appendChild(makeOption('cover', 'cover 裁剪铺满'));
            fitIn.appendChild(makeOption('stretch', 'stretch 拉伸'));
            fitIn.value = String(layer.fit || 'cover');
            fitIn.addEventListener('change', function () {
                layer.fit = fitIn.value;
                markDirty();
                refreshLayerSoon();
            });
            rowFit.appendChild(fieldRow('双边模式 fit', fitIn));

            var rIn = numInput('radius', 0, 10000);
            rIn.value = intVal(layer.radius, 0);
            bindNum(rIn, layer, 'radius', 0);
            rowFit.appendChild(fieldRow('圆角 radius', rIn));
            panel.appendChild(rowFit);

            panel.appendChild(buildOpacityRow(layer));
        } else if (layer.type === 'text') {
            var textIn = document.createElement('textarea');
            textIn.rows = 3;
            textIn.placeholder = '文本，支持 {$var} 与 {$var|default="xx"} 模板语法';
            textIn.value = editValue(layer.text);
            textIn.addEventListener('input', function () {
                layer.text = parseEditValue(textIn.value);
                markDirty();
                refreshLayerSoon();
            });
            panel.appendChild(fieldRow('文本 text', textIn));

            var rowFs = el('div', 'pe-row2');
            var sizeIn = numInput('size', 6, 500);
            sizeIn.value = intVal(layer.size, 24);
            bindNum(sizeIn, layer, 'size', 6);
            rowFs.appendChild(fieldRow('字号 size', sizeIn));

            var fontIn = document.createElement('select');
            fontIn.appendChild(makeOption('', '默认'));
            [['yahei', '微软雅黑'], ['simhei', '黑体'], ['simkai', '楷体'], ['simsun', '宋体'], ['dengxian', '等线'], ['arial', 'Arial'], ['times', 'Times']].forEach(function (f) {
                fontIn.appendChild(makeOption(f[0], f[1]));
            });
            fontIn.value = layer.font ? String(layer.font) : '';
            fontIn.addEventListener('change', function () {
                layer.font = fontIn.value === '' ? undefined : fontIn.value;
                markDirty();
                refreshLayerSoon();
            });
            rowFs.appendChild(fieldRow('字体 font', fontIn));
            panel.appendChild(rowFs);

            var colorIn = document.createElement('input');
            colorIn.type = 'text';
            colorIn.placeholder = '#RRGGBB / #RRGGBBAA';
            colorIn.value = String(layer.color || '#333333');
            var colorWrap = colorRow(colorIn);
            var picker = colorWrap.querySelector('input[type=color]');
            syncPicker(colorIn, picker);
            colorIn.addEventListener('input', function () {
                layer.color = colorIn.value;
                syncPicker(colorIn, picker);
                markDirty();
                refreshLayerSoon();
            });
            panel.appendChild(fieldRow('颜色 color', colorWrap));

            var rowMw = el('div', 'pe-row2');
            var mwIn = numInput('max_width', 0, 10000);
            mwIn.value = intVal(layer.max_width, 0);
            mwIn.placeholder = '不断行';
            bindNum(mwIn, layer, 'max_width', 0);
            rowMw.appendChild(fieldRow('断行宽 max_width', mwIn));

            var lhIn = numInput('line_height', 0.8, 5, 0.1);
            lhIn.value = numVal(layer.line_height, 1.4);
            lhIn.addEventListener('input', function () {
                layer.line_height = Math.max(0.8, numVal(lhIn.value, 1.4));
                markDirty();
                refreshLayerSoon();
            });
            rowMw.appendChild(fieldRow('行高 line_height', lhIn));
            panel.appendChild(rowMw);

            // 框内行对齐（多行/断行时每行在块内的水平对齐），独立于水平定位 align
            var taRow = el('div', 'pe-form-row');
            var taSel = document.createElement('select');
            taSel.appendChild(makeOption('left', '左'));
            taSel.appendChild(makeOption('center', '居中'));
            taSel.appendChild(makeOption('right', '右'));
            taSel.value = String(layer.text_align || 'left');
            taSel.title = '多行/断行文字在块宽度内的水平对齐，与「水平」定位互不影响';
            taSel.addEventListener('change', function () {
                layer.text_align = taSel.value === 'left' ? undefined : taSel.value;
                markDirty();
                refreshLayerSoon();
            });
            taRow.appendChild(fieldRow('行对齐 text-align', taSel, '多行/断行文字在块内的水平对齐，与「水平」定位互不影响'));
            panel.appendChild(taRow);

            var checkRow = el('div', 'pe-form-row pe-inline');
            checkRow.appendChild(buildCheck('粗体 bold', layer.bold, function (v) { layer.bold = v ? true : undefined; markDirty(); refreshLayerSoon(); }));
            checkRow.appendChild(buildCheck('斜体 italic', layer.italic, function (v) { layer.italic = v ? true : undefined; markDirty(); refreshLayerSoon(); }));
            panel.appendChild(checkRow);
        } else {
            // qrcode
            var contentIn = document.createElement('textarea');
            contentIn.rows = 3;
            contentIn.placeholder = '二维码内容，支持 {$link|default="https://..."}';
            contentIn.value = editValue(layer.content);
            contentIn.addEventListener('input', function () {
                layer.content = parseEditValue(contentIn.value);
                markDirty();
                refreshLayerSoon();
            });
            panel.appendChild(fieldRow('内容 content', contentIn));

            var rowQr = el('div', 'pe-row2');
            var sizeIn = numInput('size', 8, 10000);
            sizeIn.value = intVal(layer.size, 160);
            bindNum(sizeIn, layer, 'size', 8);
            rowQr.appendChild(fieldRow('边长 size', sizeIn));

            var eccIn = document.createElement('select');
            eccIn.appendChild(makeOption('', '默认'));
            ['L', 'M', 'Q', 'H'].forEach(function (v) { eccIn.appendChild(makeOption(v, v)); });
            eccIn.value = layer.ecc ? String(layer.ecc) : '';
            eccIn.addEventListener('change', function () {
                layer.ecc = eccIn.value === '' ? undefined : eccIn.value;
                markDirty();
            });
            rowQr.appendChild(fieldRow('容错 ecc', eccIn));
            panel.appendChild(rowQr);

            var rowQm = el('div', 'pe-row2');
            var mgIn = numInput('margin', 0, 10);
            mgIn.value = layer.margin !== undefined && layer.margin !== null ? layer.margin : '';
            mgIn.placeholder = '默认';
            mgIn.addEventListener('input', function () {
                layer.margin = mgIn.value === '' ? undefined : Math.max(0, Math.min(10, intVal(mgIn.value, 2)));
                markDirty();
            });
            rowQm.appendChild(fieldRow('静区 margin', mgIn));
            panel.appendChild(rowQm);

            panel.appendChild(buildOpacityRow(layer));
        }
    }

    /** 图片源操作行：本地上传 + 选择已上传图片（复用 tpextbuilder 上传接口 /admin/upload/upfiles 与附件选择页 /admin/attachment/index） */
    function buildSrcActionsRow(input) {
        var row = el('div', 'pe-src-actions');

        var upBtn = el('button', 'pe-btn pe-btn-mini', '上传图片');
        upBtn.type = 'button';
        upBtn.title = '上传本地图片到站点附件库，并填入图片源';

        var chooseBtn = el('button', 'pe-btn pe-btn-mini', '选择已上传');
        chooseBtn.type = 'button';
        chooseBtn.title = '从附件库选择已上传的图片';

        var fileIn = document.createElement('input');
        fileIn.type = 'file';
        fileIn.accept = 'image/*';
        // 视觉隐藏但保留在可交互树中（display:none 会从辅助树移除）
        fileIn.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;';

        upBtn.addEventListener('click', function () {
            fileIn.click();
        });

        fileIn.addEventListener('change', function () {
            var file = fileIn.files && fileIn.files[0];
            if (!file) {
                return;
            }
            fileIn.value = '';
            if (!/^image\//.test(file.type)) {
                toast('请选择图片文件', false);
                return;
            }
            upBtn.disabled = true;
            upBtn.textContent = '上传中…';
            var fd = new FormData();
            fd.append('file', file);
            fetch(boot.urls.upload, { method: 'POST', body: fd, credentials: 'same-origin' })
                .then(function (res) { return res.json(); })
                .then(function (json) {
                    if (json && json.status === 200 && json.picurl) {
                        input.value = json.picurl;
                        input.dispatchEvent(new Event('change'));
                        toast('上传成功', true);
                    } else {
                        toast((json && json.info) || '上传失败', false);
                    }
                })
                .catch(function () {
                    toast('网络错误，上传失败', false);
                })
                .finally(function () {
                    upBtn.disabled = false;
                    upBtn.textContent = '上传图片';
                });
        });

        chooseBtn.addEventListener('click', function () {
            if (typeof parent.layer === 'undefined') {
                toast('弹窗组件不可用', false);
                return;
            }
            parent.layer.open({
                type: 2,
                title: '选择已上传图片',
                area: ['880px', '560px'],
                content: boot.urls.choose + '?choose=1&limit=1&id=' + input.id
            });
        });

        row.appendChild(upBtn);
        row.appendChild(chooseBtn);
        row.appendChild(fileIn);
        return row;
    }

    function makeOption(v, label) {
        var opt = document.createElement('option');
        opt.value = v;
        opt.textContent = label;
        return opt;
    }

    /** 位置与对齐合并行：水平=align+X、垂直=valign+Y；center/middle 自动，right/bottom 的 x/y 为与右/底边（安全区边缘）的距离 */
    function buildAxisRow(layer, axis) {
        var isH = axis === 'h';
        var row = el('div', 'pe-form-row');
        var wrap = el('div', 'pe-inline');

        var select = document.createElement('select');
        if (isH) {
            select.appendChild(makeOption('left', '左'));
            select.appendChild(makeOption('center', '水平居中'));
            select.appendChild(makeOption('right', '右'));
        } else {
            select.appendChild(makeOption('top', '顶'));
            select.appendChild(makeOption('middle', '垂直居中'));
            select.appendChild(makeOption('bottom', '底'));
        }
        var key = isH ? 'align' : 'valign';
        var baseVal = isH ? 'left' : 'top';
        select.value = String(layer[key] || baseVal);

        var coordKey = isH ? 'x' : 'y';
        var input = numInput(coordKey);
        input.title = isH
            ? '左：距左边；右：与右边（安全区边缘）的距离；水平居中时自动计算'
            : '顶：距顶边；底：与底边（安全区边缘）的距离；垂直居中时自动计算';

        function isLocked() {
            return select.value === (isH ? 'center' : 'middle');
        }

        function syncInput() {
            if (isLocked()) {
                input.disabled = true;
                input.value = '';
                input.placeholder = '自动';
            } else {
                input.disabled = false;
                input.value = intVal(layer[coordKey], 0);
                input.placeholder = isH ? (select.value === 'right' ? '距右距离' : '') : (select.value === 'bottom' ? '距底距离' : '');
            }
        }

        select.addEventListener('change', function () {
            var prev = String(layer[key] || baseVal).toLowerCase();
            var next = select.value;
            // 左/右、顶/底切换时按当前视觉位置换算坐标语义（绝对坐标 ↔ 距离值），元素不跳位
            if (next !== prev && !isLocked()) {
                var node = state.layerEls[state.selected];
                var padBox = contentBox();
                if (isH) {
                    var w = node ? node.offsetWidth : intVal(layer.width, 0);
                    var curLeft = node ? (parseFloat(node.style.left) || 0) : intVal(layer.x, 0);
                    if (next === 'right') { layer.x = Math.max(0, Math.round(padBox.x + padBox.w - w - curLeft)); }
                    if (next === 'left') { layer.x = Math.round(curLeft); }
                } else {
                    var h = node ? node.offsetHeight : intVal(layer.height, 0);
                    var curTop = node ? (parseFloat(node.style.top) || 0) : intVal(layer.y, 0);
                    if (next === 'bottom') { layer.y = Math.max(0, Math.round(padBox.y + padBox.h - h - curTop)); }
                    if (next === 'top') { layer.y = Math.round(curTop); }
                }
            }
            layer[key] = next === baseVal ? undefined : next;
            syncInput();
            markDirty();
            refreshLayerSoon();
        });

        input.addEventListener('input', function () {
            if (input.disabled) {
                return;
            }
            layer[coordKey] = intVal(input.value, 0);
            markDirty();
            refreshLayerSoon();
        });

        syncInput();
        wrap.appendChild(select);
        wrap.appendChild(input);
        row.appendChild(el('label', '', isH ? '水平' : '垂直'));
        row.appendChild(wrap);
        return row;
    }

    function bindNum(input, layer, key, min) {
        input.addEventListener('input', function () {
            var v = intVal(input.value, min !== undefined ? min : 0);
            if (min !== undefined) {
                v = Math.max(min, v);
            }
            layer[key] = input.value === '' && min === 0 ? undefined : v;
            if (input.value === '' && min === 0) {
                layer[key] = undefined;
            }
            markDirty();
            refreshLayerSoon();
        });
    }

    function buildOpacityRow(layer) {
        var inWrap = el('div', 'pe-inline');
        var opIn = numInput('opacity', 0, 100);
        opIn.value = intVal(layer.opacity, 100);
        opIn.addEventListener('input', function () {
            layer.opacity = Math.max(0, Math.min(100, intVal(opIn.value, 100)));
            markDirty();
            refreshLayerSoon();
        });
        inWrap.appendChild(opIn);
        inWrap.appendChild(el('span', 'pe-tip-inline', '0-100'));
        return fieldRow('不透明度 opacity', inWrap);
    }

    function buildCheck(label, checked, onChange) {
        var wrap = el('label', 'pe-check');
        var input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!checked;
        input.addEventListener('change', function () { onChange(input.checked); });
        wrap.appendChild(input);
        wrap.appendChild(el('span', '', label));
        return wrap;
    }

    function renderPanelLayer() {
        buildLayerPanel();
    }

    /* ================= 图层增删 ================= */

    function addLayer(type) {
        var c = state.config;
        var layer;
        if (type === 'text') {
            layer = { type: 'text', text: '新文字', x: 40, y: 40, size: 32, color: '#333333' };
        } else if (type === 'image') {
            layer = { type: 'image', src: '', x: Math.round(c.width / 2 - 100), y: 60, width: 200, height: 200 };
        } else {
            layer = { type: 'qrcode', content: '', x: Math.round(c.width / 2 - 80), y: 60, size: 160 };
        }
        c.layers.push(layer);
        markDirty();
        renderCanvas();
        renderList();
        select(c.layers.length - 1);
    }

    /* ================= JSON 面板 ================= */

    function applyJson() {
        var text = $('pe-json').value;
        var parsed;
        try {
            parsed = JSON.parse(text);
        } catch (e) {
            toast('JSON 解析失败: ' + e.message, false);
            return;
        }
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.layers)) {
            toast('配置需为对象且包含 layers 数组', false);
            return;
        }
        parsed.width = Math.max(1, intVal(parsed.width, 750));
        parsed.height = Math.max(1, intVal(parsed.height, 1334));
        parsed.format = String(parsed.format || 'png');
        parsed.quality = Math.max(10, Math.min(100, intVal(parsed.quality, 90)));
        state.config = parsed;
        state.selected = -1;
        markDirty();
        renderCanvas();
        renderList();
        buildCanvasPanel();
        buildLayerPanel();
        $('pe-json').value = JSON.stringify(parsed, null, 2);
        toast('JSON 已应用', true);
    }

    /* ================= 保存 / 渲染预览 ================= */

    function post(url, fields) {
        var body = new FormData();
        body.append('__token__', boot.token);
        Object.keys(fields).forEach(function (k) {
            body.append(k, fields[k]);
        });
        return fetch(url, { method: 'POST', body: body, credentials: 'same-origin' });
    }

    function save() {
        var btn = $('pe-save');
        btn.disabled = true;
        btn.textContent = '保存中…';
        post(boot.urls.save, { id: state.id, config: JSON.stringify(state.config) })
            .then(function (res) { return res.json(); })
            .then(function (json) {
                if (json.code === 0) {
                    state.dirty = false;
                    $('pe-dirty').style.display = 'none';
                    toast('已保存', true);
                } else {
                    toast(json.msg || '保存失败', false);
                }
            })
            .catch(function () { toast('网络错误，保存失败', false); })
            .finally(function () {
                btn.disabled = false;
                btn.textContent = '保存';
            });
    }

    /** sampleData 可选：变量试填数据（{$var} → 值） */
    function renderPreview(sampleData) {
        var overlay = $('pe-preview-overlay');
        overlay.classList.add('pe-show');
        overlay.innerHTML = '<div class="pe-preview-loading">渲染中，请稍候…</div>';

        var fields = { config: JSON.stringify(state.config) };
        if (sampleData && Object.keys(sampleData).length) {
            fields.data = JSON.stringify(sampleData);
        }

        post(boot.urls.render, fields)
            .then(function (res) {
                var ct = res.headers.get('Content-Type') || '';
                if (ct.indexOf('image/') === 0) {
                    return res.blob().then(function (blob) {
                        return URL.createObjectURL(blob);
                    });
                }
                return res.json().then(function (json) {
                    throw new Error(json.msg || '渲染失败');
                });
            })
            .then(function (url) {
                overlay.innerHTML = '<div class="pe-preview-box"><img alt="渲染预览" /></div>';
                overlay.querySelector('img').src = url;
            })
            .catch(function (err) {
                overlay.classList.remove('pe-show');
                toast(err.message || '渲染失败', false);
            });
    }

    /* ================= 变量试填 ================= */

    /** 收集配置中所有顶层 {$var} 变量名（点语法跳过） */
    function collectVars() {
        var found = {};
        var scan = function (v) {
            if (typeof v !== 'string') {
                return;
            }
            var m = v.match(/\{\$[a-zA-Z_][\w]*\s*(?:\||\})/g) || [];
            m.forEach(function (s) {
                var name = s.replace(/^\{\$/, '').replace(/\s*[|}]$/, '');
                if (name !== '') {
                    found[name] = true;
                }
            });
        };
        scan(state.config.background);
        scan(state.config.background_img);
        (state.config.layers || []).forEach(function (l) {
            if (l.type === 'text') { scan(l.text); }
            if (l.type === 'image') { scan(l.src); }
            if (l.type === 'qrcode') { scan(l.content); }
        });
        return Object.keys(found);
    }

    function openVarsModal() {
        var names = collectVars();
        var list = $('pe-vars-list');
        list.innerHTML = '';
        $('pe-vars-empty').style.display = names.length ? 'none' : 'block';
        $('pe-vars-render').disabled = names.length === 0;
        names.forEach(function (name) {
            var row = el('div', 'pe-vars-row');
            var lab = el('span', 'pe-vars-name', '{$' + name + '}');
            var input = document.createElement('input');
            input.type = 'text';
            input.placeholder = '留空使用 default';
            input.value = state.sampleVars[name] || '';
            input.addEventListener('input', function () {
                state.sampleVars[name] = input.value;
            });
            row.appendChild(lab);
            row.appendChild(input);
            list.appendChild(row);
        });
        $('pe-vars-overlay').classList.add('pe-show');
    }

    function closeVarsModal() {
        $('pe-vars-overlay').classList.remove('pe-show');
    }

    function renderWithVars() {
        var data = {};
        Object.keys(state.sampleVars).forEach(function (k) {
            if (state.sampleVars[k] !== '') {
                data[k] = state.sampleVars[k];
            }
        });
        closeVarsModal();
        renderPreview(data);
    }

    /* ================= 事件绑定 ================= */

    function activateTab(name) {
        ['canvas', 'layer', 'json'].forEach(function (t) {
            var tab = document.querySelector('.pe-tab[data-tab="' + t + '"]');
            var body = $('pe-panel-' + t);
            var on = t === name;
            tab.classList.toggle('active', on);
            body.style.display = on ? '' : 'none';
        });
        if (name === 'json') {
            syncJsonSoon();
        }
        if (name === 'layer' && state.selected < 0 && (state.config.layers || []).length > 0) {
            // 未选中任何图层时自动激活第一个
            select(0);
        }
    }

    /** 编辑器占满浏览器剩余高度 */
    function fitHeight() {
        var editor = $('poster-editor');
        if (!editor) {
            return;
        }
        var top = editor.getBoundingClientRect().top;
        var h = window.innerHeight - top - 16;
        editor.style.height = Math.max(480, Math.round(h)) + 'px';
    }

    function init() {
        fitHeight();
        $('pe-tpl-name').textContent = boot.name;
        $('pe-tpl-code').textContent = '#' + boot.code;

        $('pe-zoom-fit').addEventListener('click', function () { setZoom('fit'); renderCanvas(); });
        $('pe-zoom-in').addEventListener('click', function () { setZoom(getZoom() + 0.05); renderCanvas(); });
        $('pe-zoom-out').addEventListener('click', function () { setZoom(getZoom() - 0.05); renderCanvas(); });
        // 缩放输入框：手动输入百分比（change 生效，非法值回退当前值）
        $('pe-zoom-val').addEventListener('change', function () {
            var v = numVal($('pe-zoom-val').value, getZoom() * 100);
            setZoom(v / 100);
            renderCanvas();
        });

        document.querySelectorAll('#poster-editor .pe-add [data-add]').forEach(function (btn) {
            btn.addEventListener('click', function () { addLayer(btn.dataset.add); });
        });

        document.querySelectorAll('#poster-editor .pe-tab').forEach(function (tab) {
            tab.addEventListener('click', function () { activateTab(tab.dataset.tab); });
        });

        $('pe-json-apply').addEventListener('click', applyJson);
        $('pe-json-format').addEventListener('click', function () {
            try {
                $('pe-json').value = JSON.stringify(JSON.parse($('pe-json').value), null, 2);
            } catch (e) {
                toast('JSON 解析失败: ' + e.message, false);
            }
        });

        $('pe-save').addEventListener('click', save);
        $('pe-render').addEventListener('click', function () { renderPreview(); });
        $('pe-vars').addEventListener('click', openVarsModal);
        $('pe-vars-close').addEventListener('click', closeVarsModal);
        $('pe-vars-clear').addEventListener('click', function () {
            state.sampleVars = {};
            openVarsModal();
        });
        $('pe-vars-render').addEventListener('click', renderWithVars);
        var varsOverlay = $('pe-vars-overlay');
        varsOverlay.addEventListener('click', closeVarsModal);
        varsOverlay.querySelector('.pe-vars-box').addEventListener('click', function (e) {
            e.stopPropagation();
        });

        var overlay = $('pe-preview-overlay');
        overlay.addEventListener('click', function () {
            overlay.classList.remove('pe-show');
        });

        // 方向键微调
        document.addEventListener('keydown', function (e) {
            var target = e.target.tagName;
            if (target === 'INPUT' || target === 'TEXTAREA' || target === 'SELECT') {
                return;
            }
            if (state.selected < 0) {
                return;
            }
            var step = e.shiftKey ? 10 : 1;
            var keyMap = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
            if (!keyMap[e.key]) {
                return;
            }
            e.preventDefault();
            var layer = state.config.layers[state.selected];
            if (!layer) {
                return;
            }
            var dx = keyMap[e.key][0];
            var dy = keyMap[e.key][1];
            // 居中锁定轴不可微调；右/底为距离值，方向取反保持视觉方向不变
            var alignNow = String(layer.align || 'left').toLowerCase();
            var valignNow = String(layer.valign || 'top').toLowerCase();
            if (alignNow === 'center') { dx = 0; } else if (alignNow === 'right') { dx = -dx; }
            if (valignNow === 'middle') { dy = 0; } else if (valignNow === 'bottom') { dy = -dy; }
            if (dx === 0 && dy === 0) {
                return;
            }
            layer.x = intVal(layer.x, 0) + dx;
            layer.y = intVal(layer.y, 0) + dy;
            var node = state.layerEls[state.selected];
            if (node) {
                applyLayerLayout(node, layer);
            }
            syncLayerPanelPos(layer);
            markDirty();
        });

        window.addEventListener('resize', function () {
            fitHeight();
            if (state.zoom === 'fit') {
                renderCanvas();
            }
        });

        window.addEventListener('beforeunload', function (e) {
            if (state.dirty) {
                e.preventDefault();
                e.returnValue = '有未保存的修改';
                return '有未保存的修改';
            }
            return undefined;
        });

        buildCanvasPanel();
        renderList();
        renderCanvas();
        syncJsonSoon();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
