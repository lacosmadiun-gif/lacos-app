          function openHeroPosterPicker() {
            _mediaPickerTarget = 'hero-poster';
            if (!_mediaFiles.length) loadMedia(true);
            const grid = document.getElementById('media-picker-grid');
            const imgFiles = _mediaFiles.filter(f => !isVideoFile(f.url));
            if (!imgFiles.length) {
              grid.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:20px;text-align:center">Belum ada gambar di library.</div>';
            } else {
              const prev = _mediaFiles;
              _mediaFiles = imgFiles;
              rMediaGrid(grid, true);
              _mediaFiles = prev;
            }
            oModal('mo-media-picker-cms');
          }

          function openHeroVideoMobilePicker() {
            _mediaPickerTarget = 'hero-video-mobile';
            if (!_mediaFiles.length) loadMedia(true);
            const grid = document.getElementById('media-picker-grid');
            const videoFiles = _mediaFiles.filter(f => isVideoFile(f.url));
            if (!videoFiles.length) {
              grid.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:20px;text-align:center">Belum ada video di library.<br>Upload video mp4/webm dulu.</div>';
            } else {
              const prev = _mediaFiles;
              _mediaFiles = videoFiles;
              rMediaGrid(grid, true);
              _mediaFiles = prev;
            }
            oModal('mo-media-picker-cms');
          }

          function openHeroVideoPicker() {
            _mediaPickerTarget = 'hero-video';
            if (!_mediaFiles.length) loadMedia(true);
            const grid = document.getElementById('media-picker-grid');
            const videoFiles = _mediaFiles.filter(f => isVideoFile(f.url));
            if (!videoFiles.length) {
              grid.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:20px;text-align:center">Belum ada video di library.<br>Upload video mp4/webm dulu.</div>';
            } else {
              const prev = _mediaFiles;
              _mediaFiles = videoFiles;
              rMediaGrid(grid, true);
              _mediaFiles = prev;
            }
            oModal('mo-media-picker-cms');
          }

          // ── MEDIA TABS ──
          let _mediaActiveTab = 'library';
          function switchMediaTab(tab) {
            _mediaActiveTab = tab;
            const tabs = ['library', 'website'];
            tabs.forEach(t => {
              const btn = document.getElementById('media-tab-' + t);
              const content = document.getElementById('media-tab-content-' + t);
              if (!btn || !content) return;
              btn.classList.toggle('on', t === tab);
              content.style.display = t === tab ? '' : 'none';
            });
            if (tab !== 'library') document.getElementById('media-scrubber')?.classList.remove('visible');
            if (tab === 'library') loadMedia();
            if (tab === 'website') { _loadHeroVideoSetting(); loadBrandLogos(); }
          }
