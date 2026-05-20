document.addEventListener('DOMContentLoaded', function() {
    // DOM Elements
    var dropZone = document.getElementById('dropZone');
    var fileInput = document.getElementById('fileInput');
    var uploadSection = document.getElementById('uploadSection');
    var workspace = document.getElementById('workspace');
    var canvas = document.getElementById('canvas');
    var ctx = canvas.getContext('2d');
    var loadingOverlay = document.getElementById('loadingOverlay');
    var resetBtn = document.getElementById('resetBtn');
    var compareBtn = document.getElementById('compareBtn');
    var downloadBtn = document.getElementById('downloadBtn');

    // Slider elements
    var brightnessSlider = document.getElementById('brightness');
    var contrastSlider = document.getElementById('contrast');
    var saturationSlider = document.getElementById('saturation');
    var sharpnessSlider = document.getElementById('sharpness');
    var blurSlider = document.getElementById('blur');

    // Value display elements
    var brightnessValue = document.getElementById('brightnessValue');
    var contrastValue = document.getElementById('contrastValue');
    var saturationValue = document.getElementById('saturationValue');
    var sharpnessValue = document.getElementById('sharpnessValue');
    var blurValue = document.getElementById('blurValue');

    // Filter buttons
    var filterBtns = document.querySelectorAll('.filter-btn');

    // State
    var state = {
        brightness: 100,
        contrast: 100,
        saturation: 100,
        sharpness: 0,
        blur: 0,
        activeFilter: null,
        originalImageData: null,
        imageWidth: 0,
        imageHeight: 0,
        isComparing: false
    };

    var animFrameId = null;

    // Drag and drop
    dropZone.addEventListener('dragover', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over');
        var files = e.dataTransfer.files;
        if (files.length > 0 && files[0].type.startsWith('image/')) {
            loadImage(files[0]);
        }
    });

    dropZone.addEventListener('click', function() {
        fileInput.click();
    });

    fileInput.addEventListener('change', function(e) {
        if (e.target.files.length > 0) {
            loadImage(e.target.files[0]);
        }
    });

    // Maximum dimension for processing (images larger than this are downscaled)
    var MAX_DIMENSION = 4096;

    // Load image
    function loadImage(file) {
        showLoading();
        var reader = new FileReader();
        reader.onerror = function() {
            hideLoading();
            alert('Failed to read the file. Please try a different image.');
        };
        reader.onload = function(e) {
            var img = new Image();
            img.onerror = function() {
                hideLoading();
                alert('Failed to load the image. The file may be corrupted or unsupported.');
            };
            img.onload = function() {
                var w = img.width;
                var h = img.height;

                // Downscale if either dimension exceeds the limit
                if (w > MAX_DIMENSION || h > MAX_DIMENSION) {
                    var scale = Math.min(MAX_DIMENSION / w, MAX_DIMENSION / h);
                    w = Math.round(w * scale);
                    h = Math.round(h * scale);
                }

                state.imageWidth = w;
                state.imageHeight = h;
                canvas.width = w;
                canvas.height = h;
                ctx.drawImage(img, 0, 0, w, h);
                state.originalImageData = ctx.getImageData(0, 0, w, h);
                uploadSection.style.display = 'none';
                workspace.classList.add('visible');
                hideLoading();
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    // Enhancement functions
    function adjustBrightness(data, value) {
        var factor = (value - 100) * 2.55;
        for (var i = 0; i < data.length; i += 4) {
            data[i] = clamp(data[i] + factor);
            data[i + 1] = clamp(data[i + 1] + factor);
            data[i + 2] = clamp(data[i + 2] + factor);
        }
    }

    function adjustContrast(data, value) {
        var factor = value / 100;
        for (var i = 0; i < data.length; i += 4) {
            data[i] = clamp((data[i] - 128) * factor + 128);
            data[i + 1] = clamp((data[i + 1] - 128) * factor + 128);
            data[i + 2] = clamp((data[i + 2] - 128) * factor + 128);
        }
    }

    function adjustSaturation(data, value) {
        var factor = value / 100;
        for (var i = 0; i < data.length; i += 4) {
            var r = data[i];
            var g = data[i + 1];
            var b = data[i + 2];
            var hsl = rgbToHsl(r, g, b);
            hsl[1] = Math.min(1, hsl[1] * factor);
            var rgb = hslToRgb(hsl[0], hsl[1], hsl[2]);
            data[i] = rgb[0];
            data[i + 1] = rgb[1];
            data[i + 2] = rgb[2];
        }
    }

    function applySharpness(imageData, value) {
        if (value === 0) return imageData;
        var amount = value / 100;
        var w = imageData.width;
        var h = imageData.height;
        var src = imageData.data;
        var output = new Uint8ClampedArray(src);
        // Sharpening kernel
        var kernel = [
            0, -1, 0,
            -1, 5, -1,
            0, -1, 0
        ];
        for (var y = 1; y < h - 1; y++) {
            for (var x = 1; x < w - 1; x++) {
                for (var c = 0; c < 3; c++) {
                    var val = 0;
                    for (var ky = -1; ky <= 1; ky++) {
                        for (var kx = -1; kx <= 1; kx++) {
                            var idx = ((y + ky) * w + (x + kx)) * 4 + c;
                            val += src[idx] * kernel[(ky + 1) * 3 + (kx + 1)];
                        }
                    }
                    var pixIdx = (y * w + x) * 4 + c;
                    output[pixIdx] = clamp(src[pixIdx] + (val - src[pixIdx]) * amount);
                }
            }
        }
        imageData.data.set(output);
        return imageData;
    }

    function applyBlur(imageData, radius) {
        if (radius === 0) return imageData;
        var w = imageData.width;
        var h = imageData.height;
        var src = imageData.data;
        var output = new Uint8ClampedArray(src);
        var size = radius * 2 + 1;
        var total = size * size;
        for (var y = radius; y < h - radius; y++) {
            for (var x = radius; x < w - radius; x++) {
                var r = 0, g = 0, b = 0;
                for (var ky = -radius; ky <= radius; ky++) {
                    for (var kx = -radius; kx <= radius; kx++) {
                        var idx = ((y + ky) * w + (x + kx)) * 4;
                        r += src[idx];
                        g += src[idx + 1];
                        b += src[idx + 2];
                    }
                }
                var pixIdx = (y * w + x) * 4;
                output[pixIdx] = r / total;
                output[pixIdx + 1] = g / total;
                output[pixIdx + 2] = b / total;
            }
        }
        imageData.data.set(output);
        return imageData;
    }

    // Filter presets
    function applyGrayscale(data) {
        for (var i = 0; i < data.length; i += 4) {
            var avg = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
            data[i] = avg;
            data[i + 1] = avg;
            data[i + 2] = avg;
        }
    }

    function applySepia(data) {
        for (var i = 0; i < data.length; i += 4) {
            var r = data[i], g = data[i + 1], b = data[i + 2];
            data[i] = clamp(r * 0.393 + g * 0.769 + b * 0.189);
            data[i + 1] = clamp(r * 0.349 + g * 0.686 + b * 0.168);
            data[i + 2] = clamp(r * 0.272 + g * 0.534 + b * 0.131);
        }
    }

    function applyInvert(data) {
        for (var i = 0; i < data.length; i += 4) {
            data[i] = 255 - data[i];
            data[i + 1] = 255 - data[i + 1];
            data[i + 2] = 255 - data[i + 2];
        }
    }

    function applyVintage(data) {
        applySepia(data);
        // Reduce contrast
        for (var i = 0; i < data.length; i += 4) {
            data[i] = clamp((data[i] - 128) * 0.8 + 128);
            data[i + 1] = clamp((data[i + 1] - 128) * 0.8 + 128);
            data[i + 2] = clamp((data[i + 2] - 128) * 0.8 + 128);
        }
    }

    function applyWarm(data) {
        for (var i = 0; i < data.length; i += 4) {
            data[i] = clamp(data[i] + 20);
            data[i + 1] = clamp(data[i + 1] + 10);
            data[i + 2] = clamp(data[i + 2] - 10);
        }
    }

    function applyCool(data) {
        for (var i = 0; i < data.length; i += 4) {
            data[i] = clamp(data[i] - 10);
            data[i + 1] = clamp(data[i + 1]);
            data[i + 2] = clamp(data[i + 2] + 20);
        }
    }

    // Core enhancement logic (synchronous, shared by both render and download)
    function applyEnhancementsSync() {
        if (!state.originalImageData) return;
        var imageData = new ImageData(
            new Uint8ClampedArray(state.originalImageData.data),
            state.imageWidth,
            state.imageHeight
        );
        var data = imageData.data;

        // Apply adjustments
        if (state.brightness !== 100) {
            adjustBrightness(data, state.brightness);
        }
        if (state.contrast !== 100) {
            adjustContrast(data, state.contrast);
        }
        if (state.saturation !== 100) {
            adjustSaturation(data, state.saturation);
        }

        // Apply filter preset
        if (state.activeFilter) {
            switch (state.activeFilter) {
                case 'grayscale': applyGrayscale(data); break;
                case 'sepia': applySepia(data); break;
                case 'invert': applyInvert(data); break;
                case 'vintage': applyVintage(data); break;
                case 'warm': applyWarm(data); break;
                case 'cool': applyCool(data); break;
            }
        }

        // Apply sharpness (needs full imageData for convolution)
        if (state.sharpness > 0) {
            ctx.putImageData(imageData, 0, 0);
            imageData = ctx.getImageData(0, 0, state.imageWidth, state.imageHeight);
            applySharpness(imageData, state.sharpness);
        }

        // Apply blur (needs full imageData for kernel)
        if (state.blur > 0) {
            ctx.putImageData(imageData, 0, 0);
            imageData = ctx.getImageData(0, 0, state.imageWidth, state.imageHeight);
            applyBlur(imageData, state.blur);
        }

        ctx.putImageData(imageData, 0, 0);
    }

    // Apply all enhancements (debounced via requestAnimationFrame for slider interaction)
    function applyAllEnhancements() {
        if (!state.originalImageData) return;
        if (animFrameId) {
            cancelAnimationFrame(animFrameId);
        }
        animFrameId = requestAnimationFrame(function() {
            applyEnhancementsSync();
            animFrameId = null;
        });
    }

    // Slider event listeners
    var sliders = [
        { el: brightnessSlider, valueEl: brightnessValue, key: 'brightness' },
        { el: contrastSlider, valueEl: contrastValue, key: 'contrast' },
        { el: saturationSlider, valueEl: saturationValue, key: 'saturation' },
        { el: sharpnessSlider, valueEl: sharpnessValue, key: 'sharpness' },
        { el: blurSlider, valueEl: blurValue, key: 'blur' }
    ];

    sliders.forEach(function(slider) {
        slider.el.addEventListener('input', function() {
            var val = parseInt(this.value, 10);
            state[slider.key] = val;
            slider.valueEl.textContent = val;
            updateSliderProgress(this);
            if (!state.isComparing) {
                applyAllEnhancements();
            }
        });
        updateSliderProgress(slider.el);
    });

    function updateSliderProgress(sliderEl) {
        var min = parseFloat(sliderEl.min);
        var max = parseFloat(sliderEl.max);
        var val = parseFloat(sliderEl.value);
        var percent = ((val - min) / (max - min)) * 100;
        sliderEl.style.setProperty('--slider-progress', percent + '%');
    }

    // Filter button listeners
    filterBtns.forEach(function(btn) {
        btn.addEventListener('click', function() {
            var filter = this.getAttribute('data-filter');
            if (state.activeFilter === filter) {
                state.activeFilter = null;
                this.classList.remove('active');
            } else {
                filterBtns.forEach(function(b) { b.classList.remove('active'); });
                state.activeFilter = filter;
                this.classList.add('active');
            }
            if (!state.isComparing) {
                applyAllEnhancements();
            }
        });
    });

    // Reset button
    resetBtn.addEventListener('click', function() {
        state.brightness = 100;
        state.contrast = 100;
        state.saturation = 100;
        state.sharpness = 0;
        state.blur = 0;
        state.activeFilter = null;
        state.isComparing = false;

        brightnessSlider.value = 100;
        contrastSlider.value = 100;
        saturationSlider.value = 100;
        sharpnessSlider.value = 0;
        blurSlider.value = 0;

        brightnessValue.textContent = '100';
        contrastValue.textContent = '100';
        saturationValue.textContent = '100';
        sharpnessValue.textContent = '0';
        blurValue.textContent = '0';

        sliders.forEach(function(s) { updateSliderProgress(s.el); });
        filterBtns.forEach(function(b) { b.classList.remove('active'); });
        compareBtn.classList.remove('active');

        if (state.originalImageData) {
            ctx.putImageData(state.originalImageData, 0, 0);
        }
    });

    // Compare button
    compareBtn.addEventListener('click', function() {
        state.isComparing = !state.isComparing;
        this.classList.toggle('active');
        if (state.isComparing) {
            ctx.putImageData(state.originalImageData, 0, 0);
        } else {
            applyAllEnhancements();
        }
    });

    // Download button
    downloadBtn.addEventListener('click', function() {
        // If comparing, re-apply enhancements so we export the enhanced image
        if (state.isComparing) {
            applyEnhancementsSync();
        }
        canvas.toBlob(function(blob) {
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'enhanced-image.png';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            // Restore original on canvas if we were comparing
            if (state.isComparing) {
                ctx.putImageData(state.originalImageData, 0, 0);
            }
        }, 'image/png');
    });

    // Utility functions
    function clamp(val) {
        return Math.max(0, Math.min(255, Math.round(val)));
    }

    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b);
        var h, s, l = (max + min) / 2;
        if (max === min) {
            h = s = 0;
        } else {
            var d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                case g: h = ((b - r) / d + 2) / 6; break;
                case b: h = ((r - g) / d + 4) / 6; break;
            }
        }
        return [h, s, l];
    }

    function hslToRgb(h, s, l) {
        var r, g, b;
        if (s === 0) {
            r = g = b = l;
        } else {
            var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            var p = 2 * l - q;
            r = hueToRgb(p, q, h + 1/3);
            g = hueToRgb(p, q, h);
            b = hueToRgb(p, q, h - 1/3);
        }
        return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }

    function hueToRgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
    }

    function showLoading() {
        loadingOverlay.classList.add('visible');
    }

    function hideLoading() {
        loadingOverlay.classList.remove('visible');
    }
});
