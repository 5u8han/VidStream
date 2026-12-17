'use strict';
const {isAdmin,hasSameOrigin}=require('../auth');
const {readJsonBody}=require('../body');
const { sourceVersion } = require('../catalog');
const ACTIONS=new Set(['hover','hover-time','click','view','open','close','play','pause','ended','seek','watch','download','enhanced-play']);
const TOKEN=/^[a-zA-Z0-9_-]{8,80}$/;
const UI_KEYS=new Set(['stream-theme','stream-density','stream-video-scale','stream-max-previews','stream-tile-size','stream-preview-source','stream-media-fit','stream-data-saver','stream-random-seed','stream-random-enabled','stream-artist-outlines','stream-artist-palette']);
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function admin(cfg,req,res){if(!isAdmin(req,cfg)){json(res,403,{error:'Admin access required'});return false;}return true;}
function mutation(req,res){if(!(req.headers['content-type']||'').startsWith('application/json')||req.headers['sec-fetch-site']==='cross-site'){json(res,415,{error:'Same-origin JSON request required'});return false;}return true;}
function validateEvent(event) {
 if(!event||!TOKEN.test(event.id||'')||!TOKEN.test(event.visitor||'')||!ACTIONS.has(event.action))throw Error('Invalid activity event');
 const time=Date.parse(event.at);if(!Number.isFinite(time)||time>Date.now()+60000)throw Error('Invalid event timestamp');
 const details={};
 for(const key of ['position','seconds'])if(event.details?.[key]!==undefined){const n=event.details[key];if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>86400)throw Error('Invalid activity details');details[key]=n;}
 if((event.action==='watch'||event.action==='hover-time')&&(!(details.seconds>0)||details.seconds>30))throw Error('Activity heartbeats must be positive and at most 30 seconds');
 return {...event,at:new Date(time).toISOString(),details};
}
function settingsHandlers(cfg,db,schedule) {
 const store=db.store;
 return {
  get:(req,res)=>{if(!admin(cfg,req,res))return;json(res,200,{security:{mode:cfg.localPassword?'Saved owner passphrase':cfg.ldapUrl?'LDAP / configured credentials':'Configured password',username:cfg.localUsername||cfg.adminUsername||null},ui:store.setting('ui',{}),tracking:store.setting('tracking',true)});},
  scanning(req, res) {
    if (admin(cfg, req, res)) json(res, 200, schedule.settings());
  },
  async updateScanning(req, res) {
    if (!admin(cfg, req, res) || !mutation(req, res)) return;
    if (!hasSameOrigin(req, cfg)) return json(res, 403, { error: 'Same-origin JSON request required' });
    try { json(res, 200, schedule.update(await readJsonBody(req, 4096))); }
    catch (error) { json(res, error.status || 400, { error: error.message }); }
  },
  update:async(req,res)=>{
   if(!admin(cfg,req,res)||!mutation(req,res))return;
   try{const body=await readJsonBody(req,16384);
    if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Settings must be an object');
    if(Object.keys(body).some(key=>!['ui','tracking'].includes(key)))throw Error('Unsupported settings field');
    if(body.tracking!==undefined&&typeof body.tracking!=='boolean')throw Error('Invalid history setting');
    if(body.ui!==undefined){if(!body.ui||typeof body.ui!=='object'||Array.isArray(body.ui))throw Error('Invalid view preferences');const values=store.setting('ui',{});for(const [key,value] of Object.entries(body.ui)){if(!UI_KEYS.has(key)||typeof value!=='string'||value.length>100)throw Error('Invalid view preference');values[key]=value;}store.setSetting('ui',values);}
    if(body.tracking!==undefined){if(typeof body.tracking!=='boolean')throw Error('Invalid history setting');store.setSetting('tracking',body.tracking);}
    json(res,200,{ok:true});
   }catch(e){json(res,400,{error:e.message});}
  },
  events:async(req,res)=>{
   if(!admin(cfg,req,res)||!mutation(req,res))return;
   try{
    const body=await readJsonBody(req,65536);if(!Array.isArray(body.events)||body.events.length>100)throw Error('Send up to 100 events');
    const accepted = [], rejected = [], batch = [];
    const tracking = store.setting('tracking', true);
    for (const event of body.events.map(validateEvent)) {
      const item = db.get(event.itemId);
      if (!item) {
        rejected.push(event.id);
        continue;
      }
      if (tracking) batch.push({ item, event });
      accepted.push(event.id);
    }
    if (batch.length) store.trackBatch(batch);
    json(res, 200, { accepted, rejected, tracking });
   }catch(e){json(res,400,{error:e.message});}
  },
  resume: async (req, res, params) => {
    if (!admin(cfg, req, res) || !mutation(req, res)) return;
    try {
      const item = db.get(params.id);
      if (!item || item.type !== 'video') return json(res, 404, { error: 'Video not found' });
      const body = await readJsonBody(req, 4096);
      const { position, at, version } = body || {};
      if (!Number.isFinite(position) || position < 0 || position > (item.duration || Number.MAX_SAFE_INTEGER) + 1 ||
          !Number.isSafeInteger(at) || at < 0 || at > Date.now() + 60_000)
        return json(res, 400, { error: 'Invalid playback position' });
      if (version !== sourceVersion(item)) return json(res, 409, { error: 'Video source changed' });
      store.savePlaybackPosition(item, position, at);
      return json(res, 200, { position: item.resumePosition });
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
  },
  activity(req, res) {
    if (!admin(cfg, req, res)) return;
    const q = new URL(req.url, 'http://x').searchParams;
    const item = q.get('item') ? db.get(q.get('item')) : null;
    if (q.get('item') && !item) return json(res, 404, { error: 'Media not found' });
    const stats = item ? store.activityStats(item) : null;
    if (q.get('summary') === '1') return json(res, 200, { stats });
    const rawBefore = Number(q.get('before'));
    const before = Number.isSafeInteger(rawBefore) && rawBefore > 0 ? rawBefore : null;
    json(res, 200, { ...store.activityPage(before, 100, item ? store.key(item) : null), stats });
  },
 };
}
module.exports={settingsHandlers,validateEvent};
