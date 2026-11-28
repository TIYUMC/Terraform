/**
 * main.js — 主入口
 * 初始化、启动循环、模块连接
 *
 * 任务书可读化批次：头部补全「方法清单」字段（纯注释，零代码改动）
 * 方法清单：
 *   - init
 *   - _onTitleVisibility
 *   - _startTitleParticles
 *   - spawnLoop
 *   - loop
 *   - _stopTitleParticles
 *   - _showTitle
 *   - _renderTitleSlots
 *   - _animateTitleLetters
 *   - _animateButtonsIn
 *   - _spawnParticles
 *   - _flashSave
 *   - _showConfirm
 *   - _confirmResolve
 *   - _askOverride
 *   - _addTitleTransition
 *   - _hideTitle
 *   - _startNewGame
 *   - _continueGame
 *   - _setToolbarIcons
 *   - _setIconInner
 *   - _setBtnIcon
 *   - _setHudIcon
 *   - _selectTool
 *   - _jumpToSeason
 *   - _addInventoryButton
 *   - _toggleTreeFarm
 *   - _swapIcon
 *
 */
(function () {
  'use strict';

  /** 初始化游戏 */
  async function init() {
    // 先加载像素贴图
    await ASSETS.preload();

    Farm.init();
    TreeFarm.init(); // 树场（独立子场景）初始化：随机预置树
    Player.init();
    UI.init();

    // 用真实贴图替换工具栏 emoji 图标
    _setToolbarIcons();
    UI._renderBottomHotbar();


    // 连接引擎回调
    Engine.onHourChange = (hour, minute) => {
      UI.render();
    };

    // 积雪等按「游戏刻」推进（与渲染帧率无关）：每游戏分钟 1 刻
    Engine.onTick = () => {
      if (typeof UI !== 'undefined' && UI._tickSnow) UI._tickSnow();
    };

    // 每分钟刷新 HUD 时钟，并缓慢恢复体力
    Engine.onMinuteChange = (hour, minute) => {
      Player.regenStamina(DATA.STAMINA_REGEN_PER_MIN);
      UI._updateHUD();
    };

    Engine.onNewDay = (day, season, year) => {
      // 先标记脏格，确保下一帧渲染时重建缓存（季节变化、落叶堆更新都需要）
      UI.markFarmDirty();
      // 结算（继续按钮）已处理了农活更新，这里只需渲染
      UI.render();
      // 跨天若仍下雨，重新浇灌（Farm.resetWater 已清空当日 watered），让作物次日继续靠雨水生长；冬天是雪不浇
      if (typeof UI !== 'undefined' && UI.isRaining && UI._rainWaterFields && typeof UI._isWinter === 'function' && !UI._isWinter()) UI._rainWaterFields();
      // 跨天推进秋日落叶：每树3%概率、每天≤2格、总计≤10格（非秋季自动清空）
      if (typeof UI !== 'undefined' && UI._spawnDailyLitter) UI._spawnDailyLitter();
    };

    // 一天结束（午夜24:00）：自动存档
    Engine.onDayEnd = () => {
      // 标题页（未进游戏）跨天不存盘不弹结算：与 _saveOnHide 同判据（title-screen 的 overlay-visible 类）
      const _ts = document.getElementById('title-screen');
      if (_ts && _ts.classList && _ts.classList.contains('overlay-visible')) return;
      SaveGame.save();
      UI.showFullSummary();
    };

    // 关页面前静默自动存盘（第三条存档路，与午夜结算/手动存档并存）：
    // 只挂一次，开局与继续共用——_startNewGame/_continueGame 会重建游戏状态，
    // 在两段按钮绑定前注册可保证 handler 读到的始终是最新状态。
    // iOS Safari 关页走 pagehide 不走 beforeunload，两个事件挂同一 handler。
    // 防覆写闸：标题界面（未进游戏）关页不存盘，避免用当天初始态覆写已有存档。
    // 判据说明：全仓无 Engine.stop() 调用点（引擎从顶层 init 起恒 running），
    // 故不用 Engine.running，改用标题 DOM 的 overlay-visible 类（_showTitle 置、_hideTitle 撤）。
    // 刻意不 preventDefault/returnValue：静默存完即走，不弹浏览器原生「离开站点？」框。
    const _saveOnHide = function () {
      if (typeof SaveGame === 'undefined' || !SaveGame.save) return;
      var ts = document.getElementById('title-screen');
      var onTitle = !!ts && ts.classList && ts.classList.contains('overlay-visible');
      if (onTitle) return;   // 标题界面：未进游戏，不覆写存档（也不写关闭标记 → 下次进入无提示）
      // 0.6.2：记录本次关页存档结果到 localStorage 标记，进游戏时一次性提示（关页瞬间无法展示任何提示）。
      // 双 try/catch：save 与写标记都可能因存储不可用抛错，关页路径绝不 crash。
      var ok = false;
      try { ok = SaveGame.save(); } catch (e) { ok = false; }
      try {
        window.localStorage.setItem('stardew_save_last_close', JSON.stringify({
          ts: Date.now(), ok: ok, slot: SaveGame.currentSlot
        }));
      } catch (e) { /* localStorage 本身不可用：静默，不影响关闭 */ }
    };
    window.addEventListener('pagehide', _saveOnHide);
    window.addEventListener('beforeunload', _saveOnHide);

    // 0.8.4：移动端（微信/webview）关页时 pagehide/beforeunload 常被跳过、静默存不触发，
    // 改用 visibilitychange（切走/关页 document.hidden 先触发、比 pagehide 可靠）兜底存盘。
    // 复用 _saveOnHide（已含标题页拦截+存盘+关闭标记），纯新增、不动既有逻辑。
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) _saveOnHide();
    });

    // 0.6.3：关页弹原生「要离开」确认框。注册在 _saveOnHide 之后 → 先静默存档（幂等写同槽）再弹框：
    // 点「留在页面上」→ 回游戏、存档已写入零影响；点「离开」→ 正常关闭。标题界面不弹（判据与 _saveOnHide 同款），
    // 避免开页直接关也骚扰。已知局限：原生框文案浏览器写死、无「存/不存」语义；iOS 无框但静默存档照走（pagehide 未动）。
    window.addEventListener('beforeunload', function (e) {
      var ts = document.getElementById('title-screen');
      var onTitle = !!ts && ts.classList && ts.classList.contains('overlay-visible');
      if (onTitle) return;
      e.preventDefault();
      e.returnValue = '';   // Chrome 要求 returnValue 非空才弹框
    });

    // 0.6.2：读上次关页存档结果标记（一次性语义，读即清）；此时可能还盖着标题页，提示延后到 _hideTitle
    try {
      var raw = window.localStorage.getItem('stardew_save_last_close');
      if (raw) _closeNotice = JSON.parse(raw);
      window.localStorage.removeItem('stardew_save_last_close');
    } catch (e) { /* 标记损坏/存储不可用忽略 */ }

    // 开始首日
    Engine.start();
    UI.render();
    _showTitle();

    // 背包按钮快捷
    _addInventoryButton();
    // 商店按钮：开关村民商店；点面板外或点击其他区域亦可关闭
    const btnShop = document.getElementById('btn-shop');
    if (btnShop) btnShop.addEventListener('click', () => {
      if (UI._shopOpen) { UI.closeShop(); } else { UI.openShop(); }
    });

    // 存档按钮：立即保存（带闪光效果）
    const btnSave = document.getElementById('btn-save');
    if (btnSave) btnSave.addEventListener('click', () => { SaveGame.save(); _flashSave(); });

    // 调试模式按钮（HUD 顶栏）：开调试模式 = 商店全开锁 + 作物无视浇水快生；时间节奏不在此决定，统一用倍速下拉
    const invDebug = document.getElementById('btn-inv-debug');
    if (invDebug) invDebug.addEventListener('click', () => {
      const on = !Engine.debugFast;
      Engine.setDebugFast(on);
      invDebug.classList.toggle('debug-on', on);
      if (on && typeof UI.closeSummary === 'function') UI.closeSummary();
      // 关闭调试时若在树场，强制返回农场
      if (!on && typeof UI !== 'undefined' && UI.scene === 'treeFarm') UI.toggleScene();
      // 调试开关切换：shop 开着时立即重建交易列表（全开锁/恢复锁，遮罩秒消/秒现，无需关店重开）
      if (typeof UI !== 'undefined' && UI._shopOpen && UI._buildTrades) {
        UI._trades = UI._buildTrades();
        UI._shopDirty = true;
      }
      UI.showStatus(on ? '⚡ 调试模式：商店全开锁·作物快生（时间速度用倍速下拉）'
                       : '调试模式已关闭', 1600);
    });
    // 调试·跳季下拉（底部）：直接跳到指定季节的第 1 天
    const seasonJump = document.getElementById('season-jump');
    if (seasonJump) {
      seasonJump.addEventListener('change', () => {
        const v = parseInt(seasonJump.value, 10);
        if (isNaN(v) || v < 0 || v > 3) return;
        _jumpToSeason(v);
      });
    }
    // 时间倍速下拉（0.1x / 1.0x / 10x）：只缩放 tick 间隔，与调试模式互斥（选倍速自动关调试模式）
    const timeScaleSel = document.getElementById('time-scale');
    if (timeScaleSel) timeScaleSel.addEventListener('change', () => {
      const s = parseFloat(timeScaleSel.value);
      if (isNaN(s)) return;
      Engine.setTimeScale(s);
      // debugFast 被互斥关掉 → 同步按钮视觉态
      const dbgBtn = document.getElementById('btn-inv-debug');
      if (dbgBtn) dbgBtn.classList.remove('debug-on');
      UI.showStatus('时间倍速 ' + s + 'x', 1000);
    });
    // 调试：改天气下拉（晴 / 雨 / 大风，冬季雨显示为雪）。占位项「天气…」无效值忽略；同状态不重置倒计时。
    // 0.8.29：设置面板 toggle——点「设置」齿轮按钮显/隐 #settings-panel（大框.png 背景，收拢调试下拉）
    // 0.10.2：设置面板实时显示正在播放的 BGM 曲名（轮询 SFX.bgm.scene，0 改动音频层）
    var _bgmNameTimer = null;
    function _refreshBgmName() {
      var el = document.getElementById('bgm-name');
      if (!el || typeof SFX === 'undefined') return;
      if (SFX.bgm.muted) { el.textContent = '背景音：已关闭'; return; }
      if (!SFX.bgm.src)  { el.textContent = '背景音：未播放'; return; }
      var nm = (BGM_NAMES && BGM_NAMES[SFX.bgm.scene]) || SFX.bgm.scene || '未知曲目';
      el.textContent = '现在播放：' + nm;
    }
    function _startBgmNamePoll() {
      _refreshBgmName();
      if (_bgmNameTimer) return;
      _bgmNameTimer = setInterval(_refreshBgmName, 1500);
    }
    function _stopBgmNamePoll() {
      if (_bgmNameTimer) { clearInterval(_bgmNameTimer); _bgmNameTimer = null; }
    }
    const btnSettings = document.getElementById('btn-settings');
    const settingsPanel = document.getElementById('settings-panel');
    const btnTitleSettings = document.getElementById('btn-title-settings');
    const soundPanel = document.getElementById('sound-panel');
    const aboutPanel = document.getElementById('about-panel');
    const btnSound = document.getElementById('btn-sound');
    const btnAbout = document.getElementById('btn-about');
    const btnCloseSound = document.getElementById('btn-close-sound');
    const btnCloseAbout = document.getElementById('btn-close-about');
    if (btnSettings && settingsPanel) {
      // 齿轮图标：设置.png 16x16 等比放大到 28x28（tool-icon 规格），相对路径不进 assets.js
      btnSettings.querySelector('.tool-icon').style.cssText =
        'background:url(' + ASSETS.registry.settings_icon + ') center/28px 28px no-repeat; width:28px; height:28px; image-rendering:pixelated;';
      // 0.8.35：设置面板是 fixed 全屏遮罩（z9990 盖住顶栏齿轮），0.8.31 后只有开、没有收 → 卡死。补三条出口，全部走同一收口函数：
      const _closeSettings = () => { _stopBgmNamePoll(); settingsPanel.style.display = 'none'; settingsPanel.style.zIndex = ''; };
      btnSettings.addEventListener('click', () => {
        if (settingsPanel.style.display === 'none') { settingsPanel.style.display = 'flex'; _startBgmNamePoll(); }   // 开
        else _closeSettings();                                                            // 齿轮被遮罩盖住时点不到，toggle 分支保留防呆
      });
      // 出口①：卡片内「关闭」按钮（0.8.31 全屏遮罩后顶栏齿轮被盖住，卡片内必须有可见收口）
      const btnCloseSettings = document.getElementById('btn-close-settings');
      if (btnCloseSettings) btnCloseSettings.addEventListener('click', () => { _closeSettings(); });
      // 出口②：Esc（与 credits Esc 互不冲突——credits 是 z10001 全屏层，settings 是 z9990，同按 Esc 两收不互相影响）
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const _ap = document.getElementById('about-panel'), _sp2 = document.getElementById('sound-panel');
        if ((_ap && _ap.style.display !== 'none') || (_sp2 && _sp2.style.display !== 'none')) return;   // about/sound 叠在 settings 上时，Esc 先收它们
        if (settingsPanel.style.display !== 'none') _closeSettings();
      });
      // 出口③：点遮罩空白处（卡片外）收起；点卡片内（下拉/调试开关/关闭按钮）不冒泡到遮罩
      settingsPanel.addEventListener('click', (e) => {
        if (e.target === settingsPanel) _closeSettings();
      });
    }
    // 0.10.57：标题屏「设置」入口（复用 settings-panel，开面板动态提 z 至 10002 盖住标题屏 z9999，关闭时还原）
    function _openSettingsFromTitle() {
      settingsPanel.style.zIndex = '10002';
      if (settingsPanel.style.display === 'none') { settingsPanel.style.display = 'flex'; _startBgmNamePoll(); }
    }
    if (btnTitleSettings) btnTitleSettings.addEventListener('click', _openSettingsFromTitle);

    // 0.10.61：声音/关于 独立全屏弹层（从设置卡内「声音」「关于」两钮开；big_frame 大框 + cancel 关闭叉运行时注入；z10002 盖 settings）
    const _openSound = () => { if (soundPanel) { soundPanel.style.display = 'flex'; soundPanel.style.zIndex = '10002'; } _startBgmNamePoll(); };
    const _closeSound = () => { _stopBgmNamePoll(); if (soundPanel) { soundPanel.style.display = 'none'; soundPanel.style.zIndex = ''; } };
    const _openAbout = () => { if (aboutPanel) { aboutPanel.style.display = 'flex'; aboutPanel.style.zIndex = '10002'; } };
    const _closeAbout = () => { if (aboutPanel) { aboutPanel.style.display = 'none'; aboutPanel.style.zIndex = ''; } };
    if (btnSound) btnSound.addEventListener('click', _openSound);
    if (btnAbout) btnAbout.addEventListener('click', _openAbout);
    if (btnCloseSound) btnCloseSound.addEventListener('click', _closeSound);
    if (btnCloseAbout) btnCloseAbout.addEventListener('click', _closeAbout);
    if (soundPanel) soundPanel.addEventListener('click', (e) => { if (e.target === soundPanel) _closeSound(); });
    if (aboutPanel) aboutPanel.addEventListener('click', (e) => { if (e.target === aboutPanel) _closeAbout(); });
    // Esc：最上层先收（about > sound；settings 的 Esc 已有 guard 让位）
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (aboutPanel && aboutPanel.style.display !== 'none') { _closeAbout(); return; }
      if (soundPanel && soundPanel.style.display !== 'none') _closeSound();
    });


    const weatherJump = document.getElementById('weather-jump');
    if (weatherJump) weatherJump.addEventListener('change', () => {
      const v = weatherJump.value;
      if (v !== 'clear' && v !== 'rain' && v !== 'wind') return;   // 占位项「天气…」无效值，忽略
      if (UI._weatherPhase === v) return;           // 同状态：不重置倒计时、不重复浇灌
      UI._setWeatherPhase(v);
      UI.showStatus(v === 'rain' ? '天气：雨（冬季显示为雪）' : v === 'wind' ? '天气：大风' : '天气：晴', 1000);
    });
    // 调试：跳时间下拉（早上 6:00 / 中午 12:00 / 傍晚 18:00 / 晚上 21:00）。
    // 占位项「时间…」无效值忽略；已停在目标整点则早退不闪提示；直接改 hour/minute 真值即时生效
    // （tick 是 setTimeout 链、每步读当前值继续走，无需重启；与 timeScale 完全正交，互不干扰）。
    const timeJump = document.getElementById('time-jump');
    if (timeJump) timeJump.addEventListener('change', () => {
      const v = parseInt(timeJump.value, 10);
      if (v !== 6 && v !== 12 && v !== 18 && v !== 21) return;   // 占位/非法值，忽略
      if (Engine.hour === v && Engine.minute === 0) return;      // 同状态早退，不重复跳
      Engine.hour = v;
      Engine.minute = 0;
      if (typeof UI !== 'undefined') {
        UI.markFarmDirty();
        if (typeof UI._tickSnow === 'function') UI._tickSnow();
        if (typeof UI._updateHUD === 'function') UI._updateHUD();
      }
      const names = { 6: '6:00', 12: '12:00', 18: '18:00', 21: '21:00' };
      if (typeof UI !== 'undefined' && UI.showStatus) UI.showStatus('时间：' + names[v], 1000);
    });
    // 任务书入口：底部工具栏紫色书按钮（商店右边），点开/关任务书
    // 0.9.6 调试·一键完成改方框打勾：打勾=Quest.debugCompleteAll()（自动存快照），取消勾=Quest.debugRestoreQuest() 回退到打勾前进度
    const questJump = document.getElementById('quest-jump');
    if (questJump) {
      try { questJump.checked = !!localStorage.getItem('stardew_quest_snap'); } catch (e) {}
      questJump.addEventListener('change', () => {
      if (typeof Quest === 'undefined') return;
      if (questJump.checked) {
        if (Quest.debugCompleteAll) Quest.debugCompleteAll();
        if (typeof UI !== 'undefined' && UI.showStatus) UI.showStatus('已一键完成所有任务', 1200);
      } else {
        const okQ = (Quest.debugRestoreQuest && Quest.debugRestoreQuest());
        if (typeof UI !== 'undefined' && UI.showStatus) UI.showStatus(okQ ? '已回退到打勾前进度' : '无快照可回退（打勾后刷新过页面或从未一键完成，请重新打勾再取消）', 1200);
      }
      });
    }

    const bgmToggle = document.getElementById('bgm-toggle');
    if (bgmToggle) {
      bgmToggle.checked = localStorage.getItem('stardew_bgm') !== 'off';
      bgmToggle.addEventListener('change', () => {
        if (typeof SFX === 'undefined') return;
        if (!bgmToggle.checked) { SFX.setBgmMute(true); }
        else {
          SFX.setBgmMute(false);
          if (SFX.playBgmRandom && BGM_KEYS.length) SFX.playBgmRandom(BGM_KEYS);
          else SFX.playBgm(SFX.bgm.scene || 'farm');
        }
      });
    }

    const questBtn = document.getElementById('btn-quest');
    if (questBtn) questBtn.addEventListener('click', () => { UI.openQuest(); });

    // 标题界面按钮绑定（「继续游戏」按钮已改为「存档选择下拉 + 进入游戏」）
    var _slotPickMode = 'continue';   // 0.8.27：选档入口区分——'continue'=选择存档读档 / 'new'=单人游戏覆盖开新
    const btnNewGame = document.getElementById('btn-new-game');
    // 裸绑定 `_startNewGame` 会被 addEventListener 把 MouseEvent 当第 1 参传入，
    // requestedSlot=事件对象（truthy）→ target=事件 → 落槽「空槽优先/三槽满 confirm」整段被跳过、
    // SaveGame.currentSlot 被置成事件对象（脏值）→ 后续所有无参 save() 走 SLOT_KEYS[事件]=undefined 静默失败。
    // 改箭头闭包不传参：requestedSlot=undefined → target=null → 空槽优先逻辑正常跑。
    if (btnNewGame) btnNewGame.addEventListener('click', function () {
      _slotPickMode = 'new';   // 单人游戏入口：进选档大框，选槽即覆盖开新
      _openSlotPanel();
    });
    // 存档选择： 自定义下拉（原生 <option> 弹层由浏览器自绘、无法设背景，改「按钮 + 浮层列表」）。
    // 0.8.27：选档分入口——选择存档=继续读档；单人游戏=选槽覆盖开新（_slotPickMode 区分，逻辑在面板项 click）。
    // #save-slot 原生 select 隐藏保留（作 value 兜底链路：面板项点选后写回 value，不删）。
    const selSaveSlot = document.getElementById('save-slot');
    const slotBtn = document.getElementById('save-slot-btn');
    const slotPanel = document.getElementById('save-slot-panel');
    const slotWrap = document.getElementById('save-slot-wrap');
    // 浮层背景用素材库 enchantment 深蓝横幅（base64 运行时才有，跟 ui-quest.js R['enchantment'] 同款手法）。
    // 曾给隐藏 select 装背景，现随 select 隐藏一并撤掉。
    if (selSaveSlot) selSaveSlot.style.backgroundImage = '';
    // 0.8.27：#save-slot-panel 外框走大框贴图（0.9.7 起运行时注入 ASSETS.registry.big_frame，不再引 css url），不注 enchantment（避免与大框 fill 打架）
    function _openSlotPanel() {
      if (!slotPanel) return;
      slotPanel.style.display = 'block';
      slotPanel.classList.remove('slot-panel-anim');
      void slotPanel.offsetWidth; // 强制重排，确保动画每次重放
      slotPanel.classList.add('slot-panel-anim');
    }
    // 0.6.5：贴图只贴居中卡片 #confirm-card（不是全屏遮罩 overlay），同款手法运行时注入（无则跳过、卡片纯深蓝兜底）
    const confirmCard = document.getElementById('confirm-card');
    if (confirmCard && typeof ASSETS !== 'undefined' && ASSETS.registry['enchantment'])
      confirmCard.style.backgroundImage = `url(${ASSETS.registry['enchantment']})`;
    // 提示条木框三档切换（≤4→32 / 5~10→64 / >10→128，全部 3× 放大 1:1 直贴）
    const statusMsg = document.getElementById('status-message');
    const _b32 = (typeof ASSETS !== 'undefined' && ASSETS.registry['wood_banner']) || '';
    const _b64 = (typeof ASSETS !== 'undefined' && ASSETS.registry['wood_banner_mid']) || _b32;
    const _b128 = (typeof ASSETS !== 'undefined' && ASSETS.registry['wood_banner_long']) || _b64;
    statusMsg._applyBanner = function (html) {
      const text = (html || '').replace(/<[^>]*>/g, '');
      const n = text.length;
      this.classList.remove('status-mid', 'status-xl');
      let url;
      if (n > 10) { url = 'url(' + _b128 + ')'; this.classList.add('status-xl'); }
      else if (n > 4) { url = 'url(' + _b64 + ')'; this.classList.add('status-mid'); }
      else { url = 'url(' + _b32 + ')'; }
      this.style.backgroundImage = url;
    };
    if (statusMsg && _b32) statusMsg._applyBanner('');
    // 0.6.5：是/否按钮绑定（静态 DOM 在 index.html，挂一次无累积泄漏）
    const confirmYes = document.getElementById('confirm-yes');
    const confirmNo = document.getElementById('confirm-no');
    if (confirmYes) confirmYes.addEventListener('click', function () { _confirmResolve(true); });
    if (confirmNo) confirmNo.addEventListener('click', function () { _confirmResolve(false); });
    // 0.7：标题界面「鸣谢」独立全屏 #credits-overlay（DOM 保留但已无入口——0.10.59 鸣谢/关于内容并入设置面板后，标题屏独立按钮撤掉，全屏弹窗停用；背景圆石/叉叉贴图运行时注入逻辑保留，无害）
    const creditsOverlay = document.getElementById('credits-overlay');
    const creditsClose = document.getElementById('credits-close');
    if (creditsOverlay && typeof ASSETS !== 'undefined' && ASSETS.registry.roundstone_bg)
      creditsOverlay.style.backgroundImage = 'url(' + ASSETS.registry.roundstone_bg + ')';
    if (creditsClose && typeof ASSETS !== 'undefined' && ASSETS.registry['cancel'])
      creditsClose.style.backgroundImage = `url(${ASSETS.registry['cancel']})`;
    const _hideCredits = function () { if (creditsOverlay) creditsOverlay.classList.remove('show'); };

    if (creditsClose) creditsClose.addEventListener('click', function () { _hideCredits(); });
    // 面板关闭叉叉：初始化 --cancel-frame CSS 变量（贴 cancel 贴图，JS 喂，同 _ensureFocusFrame 惯例）
    if (typeof ASSETS !== 'undefined' && ASSETS.registry['cancel'])
      document.documentElement.style.setProperty('--cancel-frame', 'url("' + ASSETS.registry['cancel'] + '")');
    // 0.9.7：运行时不读源码根任何 png，素材只走 ASSETS.registry——标题屏圆石/设置卡片大框/存档面板大框/设置关闭叉 全改运行时注入（desktop 4 张源 png 已内联，css/index 的 6 处 url() 直引全废）
    if (typeof ASSETS !== 'undefined' && ASSETS.registry) {
      const R = ASSETS.registry;
      const _titleBg = document.querySelector('#title-bg');
      if (_titleBg && R.roundstone_bg) _titleBg.style.backgroundImage = 'url(' + R.roundstone_bg + ')';
      // 0.10.61：big_frame 大框注到 3 张卡片（设置/声音/关于）
      if (R.big_frame) document.querySelectorAll('.settings-card').forEach(function (c) { c.style.backgroundImage = 'url(' + R.big_frame + ')'; });
      const _savePanel = document.getElementById('save-slot-panel');
      if (_savePanel && R.big_frame) _savePanel.style.backgroundImage = 'url(' + R.big_frame + ')';
      // 0.10.61：cancel 关闭叉注到 3 个关闭按钮
      if (R.cancel) ['btn-close-settings', 'btn-close-sound', 'btn-close-about'].forEach(function (id) { const b = document.getElementById(id); if (b) b.style.background = 'url(' + R.cancel + ') center / 26px 26px no-repeat'; });
      // 0.10.61：标题屏「设置」按钮齿轮（同顶栏 settings_icon，尺寸交 CSS）
      const _titleGear = document.querySelector('#btn-title-settings .tool-icon');
      if (_titleGear && R.settings_icon) _titleGear.style.background = 'url(' + R.settings_icon + ') center / 20px 20px no-repeat';

    }
    const closeInventory = document.getElementById('close-inventory');
    const closeShop = document.getElementById('close-shop');
    const closeQuest = document.getElementById('close-quest');
    if (closeInventory) closeInventory.addEventListener('click', () => UI.closeInventory());
    if (closeShop) closeShop.addEventListener('click', () => { UI.closeShop(); });
    if (closeQuest) closeQuest.addEventListener('click', () => { UI.closeQuest(); });
    document.addEventListener('keydown', function (e) {
      if (creditsOverlay && e.key === 'Escape' && creditsOverlay.classList.contains('show')) _hideCredits();
    });
    if (slotBtn && slotPanel && selSaveSlot) {
      // 按钮 click → toggle 浮层（none/block）
      slotBtn.addEventListener('click', function () {
        _slotPickMode = 'continue';   // 选择存档入口：读档继续
        var open = slotPanel.style.display === 'none';
        slotPanel.style.display = open ? 'block' : 'none';
        if (open) {
          slotPanel.classList.remove('slot-panel-anim');
          void slotPanel.offsetWidth; // 强制重排，确保动画每次重放
          slotPanel.classList.add('slot-panel-anim');
        } else {
          slotPanel.classList.remove('slot-panel-anim');
        }
      });
      // 面板项 click（事件委托，只监听 panel 一次）→ 写回隐藏 select value + 选中高亮 + 按钮文案同步 + 关浮层 + 选中即进
      slotPanel.addEventListener('click', function (e) {
        const opt = e.target.closest ? e.target.closest('.save-slot-opt') : null;
        if (!opt || opt.parentElement !== slotPanel) return;
        selSaveSlot.value = opt.dataset.value;   // 写回隐藏 select：兜底链路
        const items = slotPanel.querySelectorAll('.save-slot-opt');
        for (let i = 0; i < items.length; i++) items[i].classList.toggle('selected', items[i] === opt);
        slotBtn.textContent = opt.textContent;
        slotPanel.style.display = 'none';
        slotPanel.classList.remove('slot-panel-anim');
        if (opt.dataset.value === '') return;   // 防御：无 value 项不进（占位项已移除，留空防呆）
        const N = parseInt(opt.dataset.value, 10);
        if (isNaN(N)) return;
        // 0.8.27：选档按入口分语义——选择存档=继续读档；单人游戏=选槽覆盖开新；空槽一律 confirm 后开新
        // 0.6.5：原生 confirm 改自定义弹窗（微信/移动内嵌浏览器屏蔽原生 confirm）
        if (!SaveGame.hasSave(N)) {
          _showConfirm('存档 ' + N + ' 是空的，将以此槽开新游戏，继续？', function () { _startNewGame(N); }, function () {});
        } else if (_slotPickMode === 'new') {
          _showConfirm('存档 ' + N + ' 已有进度，覆盖将开新游戏、旧进度丢失，继续？', function () { _startNewGame(N); }, function () {});
        } else {
          _continueGame(N);   // 选择存档入口：直接继续读档
        }
      });
      // 点浮层外部 → 关浮层（document 委托；绑定段在 init() 只跑一次、标题页组件不随重进重挂，挂一次无累积泄漏）
      document.addEventListener('click', function (e) {
        if (e.target === btnNewGame) return;   // 0.8.27fix3: 单人游戏入口开面板的点击不被外部委托秒关
        if (slotWrap && slotWrap.contains(e.target)) return;   // 内部点击（按钮/面板项）由各自监听处理
        slotPanel.style.display = 'none';
        slotPanel.classList.remove('slot-panel-anim');
      });
    }
    // 添加切换动画
    _addTitleTransition();
  }

  // ===== 标题界面控制 =====
  var _titleParticleRAF = null;
  var _titleParticleSystem = null;
  var _titleCanvas = null;
  var _titleCtx = null;
  // visibilitychange 监听器泄漏修复。
  // 句柄提升到模块级：_startTitleParticles 只注册一次（_titleVisHandler 非空则跳过），
  // _stopTitleParticles 时 removeEventListener，杜绝「每次开店/切标题页都 addEventListener、永不 remove」的累积泄漏。
  var _titleVisHandler = null;
  var isHidden = false;   // 标题页不可见标志（模块级；_onTitleVisibility 维护、spawnLoop 读）
  function _onTitleVisibility() {
    isHidden = document.hidden;
    if (isHidden && _titleParticleRAF) {
      cancelAnimationFrame(_titleParticleRAF);
      _titleParticleRAF = null;
    }
  }

  function _startTitleParticles() {
    if (!UI || !UI.init || typeof Juice === 'undefined') {
      return;
    }
    var el = document.getElementById('title-particles');
    if (!el) return;
    if (_titleParticleRAF) { cancelAnimationFrame(_titleParticleRAF); _titleParticleRAF = null; }
    _titleCanvas = el;
    _titleCanvas.width = window.innerWidth;
    _titleCanvas.height = window.innerHeight;
    _titleCtx = _titleCanvas.getContext('2d');
    _titleParticleSystem = new Juice.ParticleSystem();
    var lastSpawnTime = 0;
    // 页面不可见时暂停动画（只注册一次，句柄由模块级 _titleVisHandler 持有，
    // _stopTitleParticles 时统一 removeEventListener，不再每次进标题页累积匿名监听）
    if (!_titleVisHandler) {
      _titleVisHandler = _onTitleVisibility;
      document.addEventListener('visibilitychange', _titleVisHandler);
    }
    function spawnLoop(ts) {
      if (!_titleParticleSystem || isHidden) return;
      if (ts - lastSpawnTime < 400) return; // 每400ms生成一次
      lastSpawnTime = ts;
      // 在整个canvas宽度范围内随机分布，高度在标题内容区域
      var cx = Math.random() * _titleCanvas.width;
      var cy = _titleCanvas.height * 0.5 + Math.random() * _titleCanvas.height * 0.3;
      _titleParticleSystem.spawn(cx, cy, {
        imgKeys: ['generic_0','generic_1','generic_2','generic_3','generic_4','generic_5','generic_6','generic_7'],
        imgSize: 12,
        count: 2, speed: 50, gravity: -25, spread: Math.PI * 1.8, spawnRadius: 15,
      });
    }
    var lastTime = performance.now();
    function loop(ts) {
      var dt = Math.min((ts - lastTime) / 1000, 0.05);
      lastTime = ts;
      _titleCtx.clearRect(0, 0, _titleCanvas.width, _titleCanvas.height);
      if (_titleParticleSystem) {
        spawnLoop(ts);
        _titleParticleSystem.update(dt);
        _titleParticleSystem.draw(_titleCtx);
      }
      // 调试：显示canvas尺寸
      // console.log('[title] canvas size:', _titleCanvas.width, 'x', _titleCanvas.height, 'particles:', _titleParticleSystem.list.length);
      _titleParticleRAF = requestAnimationFrame(loop);
    }
    _titleParticleRAF = requestAnimationFrame(loop);
  }

  function _stopTitleParticles() {
    if (_titleParticleRAF) { cancelAnimationFrame(_titleParticleRAF); _titleParticleRAF = null; }
    _titleParticleSystem = null;
    _titleCanvas = null;
    _titleCtx = null;
    if (_titleVisHandler) { document.removeEventListener('visibilitychange', _titleVisHandler); _titleVisHandler = null; }
  }

  // ─────────────────────────────────────────────
  // 标题页控制
  // ─────────────────────────────────────────────
  function _showTitle() {
    if (typeof SFX !== 'undefined' && SFX.stopBgm) SFX.stopBgm();
    var ts = document.getElementById('title-screen');
    if (!ts) return;
    _renderTitleSlots();
    ts.className = 'overlay-visible';
    _animateTitleLetters();
    _animateButtonsIn();
    _startTitleParticles();
  }

  /**
 * 标题页存档槽位下拉：
   * #save-slot 生成 3 个 option——有档槽文案「存档 N · 秋3日 第1年 · 10/3」（listSlots 摘要），
 * 空槽文案「存档 N · 空」，value = 槽号。0.8.27 起分入口：选择存档点槽=继续读档(_continueGame)，单人游戏点槽=覆盖开新(_startNewGame)，空槽 confirm 后开新（已移除「进入游戏」按钮）。
   * 每次进标题页重建 option（摘要随最新存档刷新）。select 不做入场动画（原生下拉加动画易穿帮）。
 * #save-slot 原生 select 已隐藏（option 弹层浏览器自绘无法设背景），option 生成循环原样搬到填充自定义浮层
   * #save-slot-panel——每项一个 <div class="save-slot-opt" data-value="N">，文案公式一字不动；sel 不再写入。
   */
  function _renderTitleSlots() {
    var panel = document.getElementById('save-slot-panel');
    if (!panel) return;
    panel.innerHTML = '';
    // 0.8.27：大框选档去掉占位项，直接罗列 3 个存档槽（listSlots 全量）
    if (typeof SaveGame === 'undefined' || !SaveGame.listSlots) return;
    SaveGame.listSlots().forEach(function (r) {
      var o = document.createElement('div');
      o.className = 'save-slot-opt';
      o.dataset.value = String(r.slot);
      o.style.setProperty('--i', String(r.slot));
      o.textContent = r.has
        ? ('存档 ' + r.slot + ' · ' + (r.summary || '未知'))
        : ('存档 ' + r.slot + ' · 空');
      panel.appendChild(o);
    });
  }

  /** 标题字母逐个弹出（MC 风格） */
  function _animateTitleLetters() {
    var logo = document.getElementById('title-logo');
    if (!logo) return;
    var text = logo.textContent;
    logo.innerHTML = '';
    for (var i = 0; i < text.length; i++) {
      var span = document.createElement('span');
      span.className = 'title-letter' + (text[i] === ' ' ? ' space' : '');
      span.textContent = text[i] === ' ' ? '\u00A0' : text[i];
      span.style.animationDelay = (i * 0.07) + 's';
      logo.appendChild(span);
    }
  }

  /** 按钮弹性入场（错开延迟） */
  function _animateButtonsIn() {
    var btns = document.querySelectorAll('.mc-btn, #save-slot-btn');
    btns.forEach(function(btn, i) {
      btn.classList.remove('btn-in');
      void btn.offsetWidth; // 触发重排
      btn.style.animationDelay = (0.6 + i * 0.12) + 's';
      btn.classList.add('btn-in');
    });
  }

  /** 浮尘粒子效果 */
  function _spawnParticles(count) {
    var container = document.getElementById('title-content');
    if (!container) return;
    // 清除旧粒子
    var old = container.querySelectorAll('.particle');
    old.forEach(function(p) { p.remove(); });
    for (var i = 0; i < count; i++) {
      var p = document.createElement('div');
      p.className = 'particle';
      p.style.left = (15 + Math.random() * 70) + '%';
      p.style.top = (40 + Math.random() * 40) + '%';
      p.style.animationDelay = (Math.random() * 3) + 's';
      p.style.animationDuration = (3 + Math.random() * 2) + 's';
      p.style.width = p.style.height = (2 + Math.random() * 4) + 'px';
      container.appendChild(p);
    }
    // 定时清理
    setTimeout(function() {
      var ps = container.querySelectorAll('.particle');
      ps.forEach(function(p) { p.remove(); });
    }, 6000);
  }

  /** 存档/读档闪光效果 */
  function _flashSave() {
    var el = document.createElement('div');
    el.className = 'save-flash';
    document.body.appendChild(el);
    setTimeout(function() { el.remove(); }, 700);
  }

  var _titleTransitionOut = null;
  var _closeNotice = null;   // 0.6.2：上次关页存档结果标记（init 读即清、_hideTitle 提示）；必须 IIFE 顶层，init 内声明则 _hideTitle 读不到
  var BGM_KEYS = ['indigo_01', 'indigo_04', 'indigo_06', 'fm_1', 'fm_2', 'fm_4'];  // 0.10.1 BGM 随机池（farm 不进池，留 fallback 兜底）
  // 0.10.2：BGM 曲名映射（indigo 用 OGA Purrple Cat tracklist 实名；fm_1~4 为 freesafemusic Freedom Motif 占位，待 dream 补实名）
  var BGM_NAMES = {
    farm: 'Farm Theme',
    indigo_01: 'Indigo Dreams',
    indigo_04: 'Saturday Morning',
    indigo_06: 'Opening the Window',
    fm_1: 'Lo-fi 1', fm_2: 'Lo-fi 2', fm_4: 'Lo-fi 4'
  };

  // 0.6.5：全局自定义 confirm 弹窗（微信/移动内嵌浏览器屏蔽原生 confirm，全走自绘 DOM；#confirm-overlay+#confirm-card 静态在 index.html，贴图只贴居中卡片）。
  // _confirmBusy 防重入（弹窗显示期间再次调用直接忽略）；overlay 不存在时兜底直接执行 onYes（不阻断流程）。
  // 显隐走 CSS .show 类（#confirm-overlay 默认 display:none，.show 时 flex 居中）。
  var _confirmBusy = false;
  var _confirmCb = null;
  function _showConfirm(msg, onYes, onNo) {
    var ov = document.getElementById('confirm-overlay');
    if (!ov) { if (onYes) onYes(); return; }
    if (_confirmBusy) return;
    _confirmBusy = true;
    var m = document.getElementById('confirm-msg');
    if (m) m.textContent = msg;
    _confirmCb = { onYes: onYes, onNo: onNo };
    ov.classList.add('show');
  }
  function _confirmResolve(res) {
    var ov = document.getElementById('confirm-overlay');
    var cb = _confirmCb; _confirmCb = null;
    if (ov) ov.classList.remove('show');
    _confirmBusy = false;
    if (res) { if (cb && cb.onYes) cb.onYes(); }
    else { if (cb && cb.onNo) cb.onNo(); }
  }
  function _askOverride(full, idx, cb) {
    // 三槽全满 → 依次问「覆盖槽 full[idx]？」：是→cb(full[idx])；否→递归下一槽；全取消→cb(null)
    if (idx >= full.length) { if (cb) cb(null); return; }
    _showConfirm('三个存档槽已满，要覆盖槽 ' + full[idx] + ' 吗？', function () {
      if (cb) cb(full[idx]);
    }, function () {
      _askOverride(full, idx + 1, cb);
    });
  }

  function _addTitleTransition() {
    var ts = document.getElementById('title-screen');
    if (!ts) return;
    ts.style.transition = 'opacity 1.2s ease-in';
    _titleTransitionOut = function(cb) {
      ts.style.opacity = '0';
      setTimeout(function() {
        ts.style.opacity = '';
        ts.style.transition = '';
        if (cb) cb();
      }, 1200);
    };
  }

  // ─────────────────────────────────────────────
  // 标题隐藏 / 关页提示
  // ─────────────────────────────────────────────
  function _hideTitle(src) {
    if (typeof SFX !== 'undefined' && SFX.playBgm) {
      const _armBgm = () => { if (SFX.playBgmRandom && BGM_KEYS.length) SFX.playBgmRandom(BGM_KEYS); else SFX.playBgm(SFX.bgm.scene || 'farm'); };
      if (SFX.readyPromise) SFX.readyPromise.then(_armBgm).catch(() => {});
      else _armBgm();
    }
    // src：'continue'=继续读档（要提示）/ 'new'=新建（不提示），缺省不提示。
    // 0.6.7：关页存档提示只跟「继续上局」相关；新建=开新档不该弹（提示里的「槽 N」还是上次的，纯噪音）。
    var ts = document.getElementById('title-screen');
    if (ts) ts.className = 'overlay-hidden';
    _stopTitleParticles();
    // 0.6.2：标题隐藏后（HUD 确定可见）一次性提示「上次关闭时是否已自动存档」。
    // 只告知、不做任何操作——失败也不自动重试（避免进游戏瞬间写旧态，语义不清）；文案不带 emoji。
    if (_closeNotice && src === 'continue') {
      if (typeof UI !== 'undefined' && UI.showStatus) {
        if (_closeNotice.ok) {
          var d = new Date(_closeNotice.ts);
          UI.showStatus('上次关闭时已自动存档（槽 ' + (_closeNotice.slot || 1) +
            ' · ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
            (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' +
            (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + '）', 3000);
        } else {
          UI.showStatus('上次关闭时自动存档失败，进度可能未保存，请手动点「存档」', 4000);
        }
      }
    }
    _closeNotice = null;   // 无条件清：新建路径不读标记也要清，别漏给下次继续（重复提示回归）
  }
  // ─────────────────────────────────────────────
  // 开局 / 续局
  // ─────────────────────────────────────────────
  function _startNewGame(requestedSlot) {
    // 落槽规则：从标题页点槽位列表进来的带 requestedSlot（该槽为空、confirm 过才进来，直接落）；
    // 点「单人游戏」进来的不传 → 空槽优先：从槽 1 往后找第一个空槽；
    // 三槽全满 → 依次 confirm 槽1/槽2/槽3 让玩家选覆盖哪个，全取消则不开局。
    var target = requestedSlot || null;
    if (!target) {
      for (var n = 1; n <= 3; n++) {
        if (!SaveGame.hasSave(n)) { target = n; break; }
      }
      if (!target) {
        // 0.6.5：三槽全满 → 依次自定义弹窗确认覆盖（微信/移动屏蔽原生 confirm）；全取消 res=null 留标题页
        _askOverride([1, 2, 3], 0, function (res) {
          if (res) _startNewGame(res);
        });
        return;
      }
    }
    SaveGame.currentSlot = target;   // 新游戏落该槽（后续无参自动存/手动存/关页静默存都落它）
    // 立即开始渲染（并行于标题淡出），避免黑屏等待
    UI._stopAnimLoop();
    Farm.init();
    TreeFarm.init();
    Player.init();
    // 初来乍到：开局 0.5s 后自动完成，获得锄头+水桶+5金
    if (typeof Quest !== 'undefined') {
      setTimeout(function() {
        Quest.claim('root');
      }, 500);
    }
    // 0.10.68 M1：开新游戏前把日历复位到春1日第1年——引擎全程恒 running（标题页也在走时），
    // 停留标题页越久 Engine.day/season/year 越往前推，若不复位，开新局会从非「春1日第1年」起。
    Engine.day = 1; Engine.season = 0; Engine.year = 1;
    Engine.start();
    UI._farmCache = null;
    UI._vegCache = null;
    UI._grassBaseCache = null;
    UI._farmCacheKey = '';
    UI._farmDirty = true;
    UI._grassOutline = null;
    UI._grassBodyCanvas = null;
    UI._grassOutlineCanvas = null;
    UI._grassDataRev = 0;
    UI._grassRingCropCache = null;
    UI._shopGShownRes = null;   // 进游戏（新游戏/读档）清 G 块「显示过的资源」记忆（上一局空格不泄漏到本局；关店不清、会话内常驻）
    Player._mainShownRes = null;   // 新游戏清主背包「显示过的资源」记忆（上一局空格不泄漏到本局）
    UI.render();
    UI._renderBottomHotbar();
    UI._invApplyHotbarSel(true);
    UI._refreshShopLock();   // 0.8.23：进游戏刷商店解锁态（老档 m3 已完成 → 恢复按钮）
    UI._startAnimLoop();
    // 标题淡出
    _titleTransitionOut(function() {
      _hideTitle('new');
    });
  }
  function _continueGame(slot) {
    // 多传 slot（标题页槽位列表点有档槽进；缺省仍走 currentSlot）
    if (!SaveGame.hasSave(slot)) return;
    // 立即开始加载和渲染（并行于标题淡出）
    UI._stopAnimLoop();
    if (!SaveGame.load(slot)) return;  // 存档损坏或丢失：中断，不覆盖存档
    UI._farmCache = null;
    UI._vegCache = null;
    UI._grassBaseCache = null;
    UI._farmCacheKey = '';
    UI._farmDirty = true;
    UI._grassOutline = null;
    UI._grassBodyCanvas = null;
    UI._grassOutlineCanvas = null;
    UI._grassDataRev = 0;
    UI._grassRingCropCache = null;
    UI._shopGShownRes = null;   // 进游戏（新游戏/读档）清 G 块「显示过的资源」记忆（上一局空格不泄漏到本局；关店不清、会话内常驻）
    Player._mainShownRes = null;   // 读档进游戏清主背包记忆（不同档的背包布局互不污染）
    UI.render();
    UI._renderBottomHotbar();
    UI._invApplyHotbarSel(true);
    UI._refreshShopLock();   // 0.8.23：进游戏刷商店解锁态（老档 m3 已完成 → 恢复按钮）
    UI._startAnimLoop();
    // 标题淡出
    _titleTransitionOut(function() {
      _hideTitle('continue');
    });
  }

  /**
   * 用 ASSETS.registry 中的真实 base64 贴图替换工具栏里的 emoji 图标。
   */
  function _setToolbarIcons() {
    _setBtnIcon('btn-shop',     'shop');
    _setBtnIcon('btn-quest',    'book_purple');
    _setHudIcon('hud-ico-stamina', 'stamina');
    _setHudIcon('hud-ico-time',    'time');
  }

  function _setIconInner(el, assetKey, alt, cls) {
    if (!el) { return false; }
    if (!ASSETS.registry[assetKey]) { return false; }
    const clsAttr = cls ? ` class="${cls}"` : '';
    el.innerHTML = `<img src="${ASSETS.registry[assetKey]}" alt="${alt}"${clsAttr}>`;
    return true;
  }

  function _setBtnIcon(btnId, assetKey) {
    const btn = document.getElementById(btnId);
    if (!btn) { return; }
    const iconEl = btn.querySelector('.tool-icon');
    if (!iconEl) { return; }
    _swapIcon(iconEl, assetKey, btnId);
  }

  /** 把指定 id 的 hud-label span 内部内容替换成贴图（无 class） */
  function _setHudIcon(hudId, assetKey) {
    const el = document.getElementById(hudId);
    _setIconInner(el, assetKey, hudId, '');
  }

  function _selectTool(toolId) {
    const btn = document.querySelector(`.tool-btn[data-tool="${toolId}"]`);
    if (btn) { btn.click(); return; }
    if (toolId === 'hoe' || toolId === 'water' || toolId === 'axe') {
      if (toolId === 'axe' && (!Player.ownedTools || !Player.ownedTools.axe)) {
        UI.showStatus('先去商店 (B) 买把木斧头再砍树', 1500);
        return;
      }
      Player.selectTool(toolId);
      if (typeof UI !== 'undefined' && UI._updateHeldSlot) UI._updateHeldSlot();
      const names = { hoe: '锄头', water: '水桶', axe: '斧头' };
      UI.showStatus(`选择工具：${names[toolId]}`, 800);
    }
  }

  /** 调试：直接跳到指定季节的第 1 天（不模拟逐日流逝，仅重置季节/日期并刷新画面与积雪状态）。 */
  function _jumpToSeason(season) {
    Engine.season = season;
    Engine.day = 1;
    Engine._resetClock();
    if (typeof UI !== 'undefined') {
      UI.markFarmDirty();
      if (typeof UI._tickSnow === 'function') UI._tickSnow();
      if (typeof UI._updateHUD === 'function') UI._updateHUD();
    }
    const names = ['春', '夏', '秋', '冬'];
    if (typeof UI !== 'undefined' && UI.showStatus) UI.showStatus(`⚡ 跳到 ${names[season]}季 · 第1天`, 1200);
  }

  function _addInventoryButton() {
    const anchor = document.getElementById('btn-shop');
    const invBtn = document.createElement('div');
    invBtn.className = 'tool-btn';
    invBtn.id = 'btn-inventory';
    invBtn.innerHTML = '<div class="tool-icon"></div><div class="tool-name">背包</div>';
    invBtn.addEventListener('click', () => UI.openInventory());
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(invBtn, anchor);
    } else {
      const toolbar = document.getElementById('toolbar-buttons');
      if (toolbar) toolbar.appendChild(invBtn);
    }
    const iconEl = invBtn.querySelector('.tool-icon');
    if (iconEl) _setIconInner(iconEl, 'bundle_filled', '背包', 'tool-icon-img');
  }

  /** 主农场 ↔ 树场 切换（工具栏的树场按钮已移除，导航改由画布左上角箭头承担）。 */
  function _toggleTreeFarm() {
    if (typeof UI === 'undefined' || !UI.toggleScene) return;
    UI.toggleScene();
    SFX.play('gate');
  }

  /** 把图标换成贴图，同时保留原本在 .tool-icon 内的 .tool-badge（如种子价格标签） */
  function _swapIcon(iconEl, assetKey, alt) {
    const badge = iconEl.querySelector('.tool-badge');
    if (!_setIconInner(iconEl, assetKey, alt, 'tool-icon-img')) return;
    if (badge) iconEl.appendChild(badge);
  }

  // 暴露到全局，供 HTML onclick 使用
  window._startNewGame = _startNewGame;
  window._continueGame = _continueGame;

  // 启动
  window.addEventListener('DOMContentLoaded', init);
})();
