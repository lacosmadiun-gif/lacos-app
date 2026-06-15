          async function _loadHeroVideoSetting() {
            try {
              const s = await api('GET', '/settings');
              const url = s?.hero_video_url || '';
              const urlM = s?.hero_video_mobile_url || '';
              cfg.hero_video_url = url;
              cfg.hero_video_mobile_url = urlM;
              const inp = document.getElementById('s-hero-video');
              if (inp) { inp.value = url; _updateHeroVideoPreview(url); }
              const inpM = document.getElementById('s-hero-video-mobile');
              if (inpM) { inpM.value = urlM; _updateHeroVideoMobilePreview(urlM); }
              const urlP = s?.hero_poster_url || '';
              cfg.hero_poster_url = urlP;
              const inpP = document.getElementById('s-hero-poster');
              if (inpP) { inpP.value = urlP; _updateHeroPosterPreview(urlP); }
            } catch { }
          }

          function _updateHeroVideoPreview(url) {
            const wrap = document.getElementById('s-hero-video-preview');
            const vid  = document.getElementById('s-hero-video-el');
            if (!wrap || !vid) return;
            if (url && isVideoFile(url)) { vid.src = url; wrap.style.display = 'block'; }
            else { wrap.style.display = 'none'; vid.src = ''; }
          }

          function _updateHeroVideoMobilePreview(url) {
            const wrap = document.getElementById('s-hero-video-mobile-preview');
            const vid  = document.getElementById('s-hero-video-mobile-el');
            if (!wrap || !vid) return;
            if (url && isVideoFile(url)) { vid.src = url; wrap.style.display = 'block'; }
            else { wrap.style.display = 'none'; vid.src = ''; }
          }

          let _svSiteMediaT = null;
          function svSiteMedia() {
            clearTimeout(_svSiteMediaT);
            _svSiteMediaT = setTimeout(async () => {
              const url = document.getElementById('s-hero-video')?.value.trim() || null;
              _updateHeroVideoPreview(url || '');
              try {
                await api('PUT', '/settings', { hero_video_url: url });
                cfg.hero_video_url = url;
                toast('Hero video disimpan');
              } catch { toast('Gagal simpan', 'danger'); }
            }, 800);
          }

          let _svSiteMediaMobileT = null;
          function svSiteMediaMobile() {
            clearTimeout(_svSiteMediaMobileT);
            _svSiteMediaMobileT = setTimeout(async () => {
              const url = document.getElementById('s-hero-video-mobile')?.value.trim() || null;
              _updateHeroVideoMobilePreview(url || '');
              try {
                await api('PUT', '/settings', { hero_video_mobile_url: url });
                cfg.hero_video_mobile_url = url;
                toast('Hero video mobile disimpan');
              } catch { toast('Gagal simpan', 'danger'); }
            }, 800);
          }

          function _updateHeroPosterPreview(url) {
            const wrap = document.getElementById('s-hero-poster-preview');
            const img  = document.getElementById('s-hero-poster-el');
            if (!wrap || !img) return;
            if (url) { img.src = url; wrap.style.display = 'block'; }
            else { wrap.style.display = 'none'; img.src = ''; }
          }

          let _svHeroPosterT = null;
          function svHeroPoster() {
            clearTimeout(_svHeroPosterT);
            _svHeroPosterT = setTimeout(async () => {
              const url = document.getElementById('s-hero-poster')?.value.trim() || null;
              _updateHeroPosterPreview(url || '');
              try {
                await api('PUT', '/settings', { hero_poster_url: url });
                cfg.hero_poster_url = url;
                toast('Hero poster disimpan');
              } catch { toast('Gagal simpan', 'danger'); }
            }, 800);
          }
