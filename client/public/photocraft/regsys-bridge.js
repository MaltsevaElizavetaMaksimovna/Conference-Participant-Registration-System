/*
 * Мост между Regsys и встроенным PhotoCraft (same-origin iframe).
 *
 * Подключается в index.html до photocraft-boot.js и работает только внутри iframe
 * с параметром ?regsys=1. Позволяет:
 *   - открыть .ora, присланный родительской страницей (без файлового диалога);
 *   - перехватить сохранение PhotoCraft (Blob + <a download>) и отдать PSD родителю;
 *   - выполнить «Трансформировать» по кнопке, не полагаясь на Ctrl+T браузера.
 */
(function () {
    'use strict';

    var inFrame = window.parent && window.parent !== window;
    var params = new URLSearchParams(window.location.search);
    if (!inFrame || !params.has('regsys')) return;

    var ORIGIN = window.location.origin;
    var SOURCE = 'regsys-photocraft';
    var blobs = new Map();
    var originalCreateObjectURL = URL.createObjectURL.bind(URL);
    var originalRevokeObjectURL = URL.revokeObjectURL.bind(URL);
    var originalAnchorClick = HTMLAnchorElement.prototype.click;
    var saveInFlight = false;

    function send(message) {
        message.source = SOURCE;
        window.parent.postMessage(message, ORIGIN);
    }

    URL.createObjectURL = function (blob) {
        var url = originalCreateObjectURL(blob);
        if (blob instanceof Blob) blobs.set(url, blob);
        return url;
    };

    URL.revokeObjectURL = function (url) {
        blobs.delete(url);
        return originalRevokeObjectURL(url);
    };

    // PhotoCraft отдаёт файл через Blob + <a download>. Не даём браузеру скачать его,
    // а передаём Blob родителю: тот сразу применит PSD к шаблону.
    HTMLAnchorElement.prototype.click = function () {
        if (this.hasAttribute('download') && this.href) {
            var blob = blobs.get(this.href);
            if (blob) {
                var name = this.getAttribute('download') || 'regsys-template.psd';
                blobs.delete(this.href);
                send({ type: 'saved', name: name, blob: blob });
                return;
            }
        }
        return originalAnchorClick.apply(this, arguments);
    };

    function canvas() {
        return document.getElementById('photocraft_canvas');
    }

    function isReady() {
        return !!canvas() && !document.getElementById('photocraft_loading');
    }

    function keyChord(letter, code, keyCode) {
        var target = canvas() || window;
        // Кнопка в панели Regsys забирает фокус у iframe, и PhotoCraft перестаёт видеть
        // даже синтетические сочетания клавиш. Возвращаем фокус холсту перед отправкой.
        try {
            window.focus();
            if (target.focus) {
                if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
                target.focus({ preventScroll: true });
            }
        } catch (e) {
            /* фокус — не критично для самой отправки события */
        }
        var event = new KeyboardEvent('keydown', {
            key: letter,
            code: code,
            keyCode: keyCode,
            which: keyCode,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
        });
        // Синтетические сочетания от кнопок Regsys не считаем правкой пользователя.
        event.regsysSynthetic = true;
        target.dispatchEvent(event);
    }

    function openFile(name, buffer) {
        var cv = canvas();
        if (!cv) return;
        var rect = cv.getBoundingClientRect();
        var x = rect.left + rect.width / 2;
        var y = rect.top + rect.height / 2;
        var file = new File([buffer], name || 'regsys-template.ora', {
            type: 'image/openraster',
        });
        var transfer = new DataTransfer();
        transfer.items.add(file);
        var init = {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
        };
        cv.dispatchEvent(new DragEvent('dragenter', init));
        cv.dispatchEvent(new DragEvent('dragover', init));
        cv.dispatchEvent(new DragEvent('drop', init));
        send({ type: 'opened' });
    }

    function waitReady() {
        if (isReady()) {
            send({ type: 'ready' });
            return;
        }
        var timer = window.setInterval(function () {
            if (isReady()) {
                window.clearInterval(timer);
                send({ type: 'ready' });
            }
        }, 150);
    }

    window.addEventListener('message', function (event) {
        if (event.origin !== ORIGIN || event.source !== window.parent) return;
        var data = event.data;
        if (!data || data.source !== SOURCE) return;
        if (data.type === 'open' && data.buffer) {
            if (isReady()) {
                openFile(data.name, data.buffer);
            } else {
                // Мост ещё не видел готовности — дождёмся и откроем.
                var timer = window.setInterval(function () {
                    if (isReady()) {
                        window.clearInterval(timer);
                        openFile(data.name, data.buffer);
                    }
                }, 150);
            }
        } else if (data.type === 'save') {
            if (saveInFlight) return;
            saveInFlight = true;
            window.setTimeout(function () {
                saveInFlight = false;
            }, 1500);
            keyChord('s', 'KeyS', 83);
        } else if (data.type === 'transform') {
            keyChord('t', 'KeyT', 84);
        }
    });

    // Любое действие пользователя внутри PhotoCraft означает, что макет мог измениться:
    // родитель спросит подтверждение перед закрытием без сохранения.
    function touched(event) {
        if (event && event.regsysSynthetic) return;
        send({ type: 'interacted' });
    }
    ['pointerdown', 'keydown', 'input', 'wheel'].forEach(function (name) {
        window.addEventListener(name, touched, true);
    });

    waitReady();
})();
