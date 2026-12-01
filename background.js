importScripts('telemetry.js','summary.js');
const defaults={sites:'youtube.com, instagram.com, x.com, netflix.com',minutes:15,growthSeconds:600,petEnabled:true,petHidden:false,petType:'monkey'};
const get=async()=>({...defaults,...await chrome.storage.local.get(['sites','minutes','growthSeconds','petEnabled','petHidden','petType','session','todos'])});
const put=session=>chrome.storage.local.set({session});
const host=url=>{try{return new URL(url).hostname.toLowerCase()}catch{return ''}};
const isDistract=(url,sites)=>{const h=host(url);return sites.split(/[,\n]/).map(s=>s.trim().toLowerCase().replace(/^https?:\/\//,'').split('/')[0]).filter(Boolean).some(s=>h===s||h.endsWith('.'+s))};
const send=(id,m)=>chrome.tabs.sendMessage(id,m);
let chain=Promise.resolve();
function serial(fn){const p=chain.then(fn);chain=p.catch(()=>{});return p}
async function count(s,active){const now=Date.now();if(s.countSince){s.elapsedMs=(s.elapsedMs||0)+Math.max(0,Math.min(now-s.countSince,30000));}s.countSince=active?now:null;}
async function current(){const w=await chrome.windows.getLastFocused().catch(()=>null);if(!w?.focused)return null;const tabs=await chrome.tabs.query({active:true,windowId:w.id});return tabs[0]||null}
async function activeTab(){const tabs=await chrome.tabs.query({active:true,lastFocusedWindow:true});return tabs[0]||null}
async function sync(){const {session:s,sites,petEnabled,petHidden,growthSeconds,petType}=await get();if(!s)return;const tab=await current();const idle=await chrome.idle.queryState(180);await UT.usageObserve(!!tab&&idle==='active',!tab?'window_unfocused':'idle').catch(()=>{});await UT.observe(tab,s,sites,idle).catch(()=>{});const distraction=!!tab?.id&&isDistract(tab.url,sites);await count(s,distraction);
  if(tab && tab.id===s.tabId && host(tab.url)===host(s.url) && (s.phase==='resting'||s.phase==='reminder'||s.phase==='writing')){
    await UT.finish('return','manual').catch(()=>{});s.phase='working';s.countSince=null;s.elapsedMs=0;s.reminderTriggered=false;s.nudgeDueLogged=false;s.pendingNotice=true;await chrome.alarms.clear('teum-reminder');await put(s);await showNotice(s,tab.id);return;
  }
  if(tab && s.phase==='working' && !distraction && /^https?:\/\//.test(tab.url||'')){s.tabId=tab.id;s.windowId=tab.windowId;s.url=tab.url;s.title=tab.title||'';}
  await put(s);
  if(!distraction){if(tab && s.pendingNotice && tab.id===s.tabId) await showNotice(s,tab.id);return;}
  if(s.phase==='working'){
    try{await send(tab.id,{type:'write',note:s.note||'',task:s.task});s.phase='writing';await put(s)}catch{}
  }
  if(s.phase==='resting'&&!s.reminderTriggered&&(s.elapsedMs||0)>=growthSeconds*1000){if(!s.nudgeDueLogged){await UT.event('nudge_due',{basis:'active_distract_time',threshold_ms:growthSeconds*1000}).catch(()=>{});s.nudgeDueLogged=true;await put(s)}try{await send(tab.id,{type:'reminder',note:s.note||'',task:s.task});s.reminderTriggered=true;s.phase='reminder';await put(s)}catch{}}
  if(petEnabled&&!petHidden)await send(tab.id,{type:'pet',elapsedMs:s.elapsedMs||0,growthSeconds,petType}).catch(()=>{});
}
async function showNotice(s,id){if(!s.pendingNotice||s.tabId!==id)return;try{const response=await send(id,{type:'notice',note:s.note||'',task:s.task});if(response?.shown){s.pendingNotice=false;await put(s)}}catch{}}
async function goBack(){const {session:s,sites}=await get();if(!s?.url)throw Error('먼저 작업 탭을 지정해줘.');let tab=s.tabId?await chrome.tabs.get(s.tabId).catch(()=>null):null;
 s.phase='working';s.pendingNotice=true;s.elapsedMs=0;s.countSince=null;s.reminderTriggered=false;s.nudgeDueLogged=false;await chrome.alarms.clear('teum-reminder');
 if(!tab||isDistract(tab.url||'',sites)||host(tab.url)!==host(s.url)){tab=await chrome.tabs.create({url:s.url,active:false});s.tabId=tab.id;s.windowId=tab.windowId;await put(s);await chrome.windows.update(tab.windowId,{focused:true});await chrome.tabs.update(tab.id,{active:true})}
 else{await put(s);await chrome.windows.update(tab.windowId,{focused:true});await chrome.tabs.update(tab.id,{active:true})}
 await UT.finish('return','button').catch(()=>{});if(tab.status==='complete')await showNotice(s,tab.id);
}
async function handle(m,sender){let data=await get(),s=data.session;
 if(m.type==='get')return data;
 if(m.type==='ut-config'){const pid=String(m.pid||'').trim().toUpperCase();if(m.enabled&&!/^[A-Z0-9_-]{1,20}$/.test(pid))return {ok:false,error:'참가자 코드는 영문·숫자·-·_로 1~20자만 입력해줘.'};const old=await UT.load();if(old.utConfig?.enabled){await UT.usageObserve(false,'recording_stopped');await UT.finish('recording_stopped');await UT.event('recording_stopped')}if(m.enabled){await chrome.storage.local.remove('utUsage');await chrome.storage.local.set({utConfig:{enabled:true,pid,usageId:crypto.randomUUID()}});await UT.event('recording_started');const cats=[...new Set(data.sites.split(/[,\n]/).map(x=>x.trim()).filter(Boolean).map(x=>UT.category('https://'+x.replace(/^https?:\/\//,''))))];await UT.event('initial_settings',{pet:data.petType,pet_enabled:data.petEnabled,pet_hidden:data.petHidden,growth_seconds:data.growthSeconds,site_categories:cats,registered_site_count:data.sites.split(/[,\n]/).filter(x=>x.trim()).length});if(s){const tab=await current();const idle=await chrome.idle.queryState(180);await UT.usageObserve(!!tab&&idle==='active',!tab?'window_unfocused':'idle')}}else await chrome.storage.local.set({utConfig:{enabled:false,pid:pid||old.utConfig?.pid||'',usageId:old.utConfig?.usageId||null}});return {ok:true}}
 if(m.type==='ut-export'){const d=await UT.load(),events=d.utEvents||[];return {ok:true,exported_at:Date.now(),schema_version:2,settings:{idle_threshold_seconds:180,site_categories:'youtube / instagram / other_registered',timing_note:'첫 알림은 활성 딴짓 시간 기준으로 예정되며 정확한 벽시계 예정 시각은 예측하지 않음'},events,session_summaries:summarizeEvents(events,d.utState),usage_sessions:summarizeUsage(events,d.utUsage,d.utConfig),in_progress:d.utState?{sid:d.utState.sid,startedAt:d.utState.startedAt,activeMs:d.utState.activeMs,segment_open:!!d.utState.segmentStart}:null,overflow:!!d.utOverflow}}
 if(m.type==='ut-clear'){await chrome.storage.local.remove(['utEvents','utState','utOverflow','utUsage','utLastReturn']);return {ok:true}}
 if(m.type==='ut-event'){const allowed={bookmark_shown:[],bookmark_submit:['chars'],bookmark_skip:[],nudge_shown:[],nudge_choice:['choice'],pet_stage:['stage','pet'],timer_view:[]};if(!Object.hasOwn(allowed,m.event))return {ok:false};const p={};for(const k of allowed[m.event]){if(k==='chars')p.chars=Math.min(500,Math.max(0,Number(m.chars)||0));if(k==='stage')p.stage=Math.min(2,Math.max(0,Number(m.stage)||0));if(k==='pet')p.pet=m.pet==='hamster'?'hamster':'monkey';if(k==='choice'&&['return','more_rest','other_activity','close','rest_5','rest_10','rest_20','activity_5'].includes(m.choice))p.choice=m.choice}await UT.emit(m.event,p);return {ok:true}}

 if(m.type==='todo-add'){const text=String(m.text||'').trim();if(!text)return {ok:false,error:'할 일을 적어줘.'};const todos=data.todos||[];todos.push({id:crypto.randomUUID(),text,done:false});await chrome.storage.local.set({todos});await UT.event('todo_added').catch(()=>{});return {ok:true,todos}}
 if(m.type==='todo-update'){const todos=data.todos||[];const todo=todos.find(x=>x.id===m.id);if(todo){const edited=typeof m.text==='string'&&todo.text!==m.text.slice(0,500);const checked=typeof m.done==='boolean'&&todo.done!==m.done;if(edited)todo.text=m.text.slice(0,500);if(checked)todo.done=m.done;await chrome.storage.local.set({todos});if(edited)await UT.event('todo_edited').catch(()=>{});if(checked){const ut=await UT.load();await UT.event(m.done?'todo_completed':'todo_unchecked',{after_return_ms:ut.utLastReturn?Math.max(0,Date.now()-ut.utLastReturn.ts):null,after_return_sid:ut.utLastReturn?.sid||null}).catch(()=>{})}}return {ok:true,todos}}
 if(m.type==='todo-delete'){const todos=(data.todos||[]).filter(x=>x.id!==m.id);await chrome.storage.local.set({todos});return {ok:true,todos}}
 if(m.type==='toggle-pet'){if(data.petEnabled!==!!m.enabled)await UT.event('setting_changed',{setting:'pet_enabled',previous:data.petEnabled,value:!!m.enabled}).catch(()=>{});await UT.event(m.enabled?'pet_on':'pet_off',{active_ms:s?.elapsedMs||0}).catch(()=>{});await chrome.storage.local.set({petEnabled:!!m.enabled,...(m.enabled?{petHidden:false}:{})});return {ok:true}}
 if(m.type==='hide-pet'){await UT.event('pet_hide',{active_ms:s?.elapsedMs||0}).catch(()=>{});await chrome.storage.local.set({petHidden:true});return {ok:true}}
 if(m.type==='restore-pet'){await UT.event('pet_restore',{active_ms:s?.elapsedMs||0}).catch(()=>{});if(!s)return {ok:false,error:'먼저 작업을 시작해줘.'};if(!data.petEnabled)return {ok:false,error:'오른쪽 위 펫 표시를 켜줘.'};await chrome.storage.local.set({petHidden:false});const tab=await activeTab();if(tab?.id&&isDistract(tab.url,data.sites)){await send(tab.id,{type:'restore-pet'}).catch(()=>{});}return {ok:true}}

 if(m.type==='settings'){const nextPet=m.petType==='hamster'?'hamster':'monkey';const cats=x=>[...new Set(x.split(/[,\n]/).map(q=>q.trim()).filter(Boolean).map(q=>UT.category('https://'+q.replace(/^https?:\/\//,''))))];if(Number(data.growthSeconds)!==Number(m.growthSeconds))await UT.event('setting_changed',{setting:'growth_seconds',previous:Number(data.growthSeconds),value:Number(m.growthSeconds)}).catch(()=>{});if(data.petType!==nextPet)await UT.event('setting_changed',{setting:'pet',previous:data.petType,value:nextPet}).catch(()=>{});if(data.sites!==m.sites)await UT.event('setting_changed',{setting:'registered_sites',previous:cats(data.sites),value:cats(m.sites),previous_count:data.sites.split(/[,\n]/).filter(x=>x.trim()).length,value_count:m.sites.split(/[,\n]/).filter(x=>x.trim()).length}).catch(()=>{});await chrome.storage.local.set({sites:m.sites,growthSeconds:m.growthSeconds,petType:m.petType==='hamster'?'hamster':'monkey'});if(s&&s.phase==='resting'&&Number(data.growthSeconds)!==Number(m.growthSeconds)){s.nudgeDueLogged=false;await put(s);await UT.event('nudge_scheduled',{basis:'active_distract_time',threshold_ms:Number(m.growthSeconds)*1000,scheduled_at:null,reason:'setting_changed'}).catch(()=>{})}return {ok:true}}
 if(m.type==='start'){await UT.finish('new_start').catch(()=>{});const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.url||!/^https?:\/\//.test(tab.url))throw Error('일반 웹사이트 탭에서 시작해줘.');if(isDistract(tab.url,data.sites))throw Error('딴짓 사이트가 아닌 작업 사이트에서 시작해줘.');await chrome.alarms.clear('teum-reminder');await put({task:'',tabId:tab.id,windowId:tab.windowId,url:tab.url,title:tab.title,note:'',phase:'working',elapsedMs:0,countSince:null});await UT.event('focus_start').catch(()=>{});await UT.usageObserve(true,'').catch(()=>{});return {ok:true}}
 if(m.type==='stop'){await UT.usageObserve(false,'work_stopped').catch(()=>{});await UT.finish('work_stopped').catch(()=>{});await UT.event('focus_stop').catch(()=>{});await chrome.alarms.clear('teum-reminder');await chrome.storage.local.remove('session');return {ok:true}}
 if(!s)return {ok:false,error:'먼저 작업을 시작해줘.'};
 if(m.type==='ready'){if(s.pendingNotice&&sender.tab?.id===s.tabId)await showNotice(s,s.tabId);await sync();return {ok:true}}
 if(m.type==='tick'){await sync();data=await get();const tab=sender.tab;return {ok:true,show:!!data.session&&data.petEnabled&&!data.petHidden&&!!tab&&isDistract(tab.url,data.sites)&&['writing','resting','reminder'].includes(data.session.phase),elapsedMs:data.session?.elapsedMs||0,growthSeconds:data.growthSeconds,petType:data.petType}}
 if(m.type==='save'||m.type==='skip'){s.note=m.type==='save'?m.note:'';s.phase='resting';await put(s);await UT.event('nudge_scheduled',{basis:'active_distract_time',threshold_ms:Number(data.growthSeconds)*1000,scheduled_at:null}).catch(()=>{});await chrome.alarms.clear('teum-reminder');return {ok:true}}
 if(m.type==='return'){await goBack();return {ok:true}}
 if(m.type==='rest'){s.phase='resting';await put(s);await UT.event('nudge_scheduled',{basis:'wall_clock',scheduled_at:Date.now()+m.minutes*60000}).catch(()=>{});await chrome.alarms.create('teum-reminder',{delayInMinutes:m.minutes});return {ok:true}}
 if(m.type==='dismiss'){s.phase='resting';await put(s);return {ok:true}}
 return {ok:false};
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{serial(()=>handle(m,s)).then(reply).catch(e=>reply({ok:false,error:e.message}));return true});
chrome.tabs.onActivated.addListener(()=>serial(sync));
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.status==='complete')serial(async()=>{await sync();const {session:s}=await get();if(s?.pendingNotice&&s.tabId===id)await showNotice(s,id)})});
chrome.windows.onFocusChanged.addListener(()=>serial(sync));
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='teum-reminder')serial(async()=>{await UT.event('nudge_due',{basis:'wall_clock'}).catch(()=>{});const {session:s}=await get();if(!s||s.phase==='working')return;s.phase='reminder';await put(s);const tab=await current();if(tab?.id)await send(tab.id,{type:'reminder',note:s.note||'',task:s.task}).catch(()=>{})})});

chrome.idle.setDetectionInterval(180);chrome.idle.onStateChanged.addListener(()=>serial(sync));

chrome.runtime.onStartup?.addListener(()=>serial(async()=>{const d=await UT.load();if(d.utUsage?.segmentStart){d.utUsage.segmentStart=null;d.utUsage.truncated=true;await chrome.storage.local.set({utUsage:d.utUsage});await UT.event('usage_interrupted',{reason:'browser_restart'});}await UT.interrupted('browser_restart').catch(()=>{})}));
chrome.runtime.onInstalled?.addListener(info=>{if(info.reason==='update')serial(()=>UT.interrupted('extension_update').catch(()=>{}))});
