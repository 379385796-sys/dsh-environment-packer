window.__ModuleLoader__.load({
  id:'dsh-environment-packer',
  factory(require) {
    const React=require('react'),h=React.createElement;
    const API='/plugins/dsh-environment-packer';

    const labels={
      TARGET_EXISTS:'目标文件夹已存在，请重新选择；没有覆盖任何内容。',
      COLD_TASK_ACTIVE:'存在未结束的任务锁。请查看独立助手；若任务已结束，请在“记录与帮助”中检查异常任务。',
      COLD_OPERATION_BUSY:'另一项启动或检查操作仍在进行，请稍后重试。',
      COLD_TASK_RUNNING_OR_UNPROVEN:'任务仍在运行，或无法证明已经安全结束。请先关闭已结束的助手窗口。',
      COLD_RECOVERED:'异常任务已安全恢复，可以重新发起备份。故障记录已保留。',
      COLD_NO_TASK:'当前没有阻止备份的任务锁，可以重新发起备份。',
      COLD_STATE_CORRUPT:'任务锁或状态记录损坏，已拒绝恢复。请保留任务目录中的诊断记录。',
      ASSISTANT_START_FAILED:'独立助手无法启动。请保持 DSH 运行；本次未开始备份。',
      ASSISTANT_HANDOFF_TIMEOUT:'助手未在期限内接管，任务已取消。',
      SAVE_DIALOG_FAILED:'原生窗口启动失败，请重试。',
      DIRECTORY_DIALOG_FAILED:'原生文件夹窗口启动失败，请重试。',
      DIRECTORY_DIALOG_TIMEOUT:'原生文件夹窗口等待超时，未开始备份。',
      DIRECTORY_DIALOG_UNAVAILABLE:'此功能需要 Windows 交互桌面。',
      DIRECTORY_DIALOG_BAD_OUTPUT:'原生窗口返回了不可用的路径，未开始备份。',
      TARGET_PARENT_MISSING:'目标文件夹不存在，请重新选择。',
      TARGET_DIRECTORY_MISSING:'目标文件夹不存在，请重新选择。',
      TARGET_DIRECTORY_NOT_FOLDER:'请选择文件夹，而不是文件。',
      TARGET_DIRECTORY_REQUIRED:'请先选择保存位置。',
      TARGET_VOLUME_FULL:'目标磁盘空间不足。',
      TARGET_VOLUME_NOT_WRITABLE:'目标位置不可写，请更换位置。',
      TARGET_VOLUME_NO_ACL:'目标位置不允许设置专用权限，请更换位置。',
      TARGET_PATH_TOO_LONG:'备份路径过长，请选择更短的路径。',
      TARGET_NAME_EXHAUSTED:'同名文件夹过多，请更换位置。',
      AUTHORIZATION_REQUIRED:'需要先勾选授权确认。',
      BACKUP_FOLDER_MISSING:'该备份文件夹已被移动或删除。',
      COLD_WINDOWS_REQUIRED:'离线备份助手目前仅支持 Windows。',
      HOT_BACKUP_DISABLED:'运行中备份已停用，请使用离线备份。',
      CLIENT_PREFERENCE_INVALID:'客户端偏好数据格式不合法，未创建任务。请刷新后重试。'
    };

    const css=`
.ep{color:var(--text);font:14px/1.65 var(--dsw-font-family,"Segoe UI","Microsoft YaHei UI",sans-serif);min-width:0;
  --surface:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#ffffff));--soft:color-mix(in srgb,var(--dsw-alias-label-primary,#20232b) 4%,var(--surface));--text:var(--dsw-alias-label-primary,#20232b);--muted:var(--dsw-alias-label-secondary,#61666b);--line:var(--dsw-alias-border-l2,#0000001a);--line-strong:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2,#00000029));--brand:var(--dsw-alias-button-info-fill,var(--dsw-alias-link,#4176e6));--good:var(--dsw-alias-state-success-primary,#16804b);--warn:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary,#79551d));--warn-bg:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 12%,var(--surface));--warn-border:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 30%,transparent);--bad:var(--dsw-alias-state-error-primary,#b42318);--bad-bg:color-mix(in srgb,var(--dsw-alias-state-error-primary,#dc2626) 10%,var(--surface));--bad-border:color-mix(in srgb,var(--dsw-alias-state-error-primary,#dc2626) 28%,transparent);--btn-fill:var(--dsw-alias-button-primary-fill,var(--brand));--btn-fill-hover:var(--dsw-alias-button-primary-hover,var(--btn-fill));--btn-ink:var(--dsw-alias-label-primary-foreground,#ffffff);--focus-ring:var(--dsw-focus-ring-color,var(--brand))}
.ep *{box-sizing:border-box}
.ep [hidden]{display:none!important}
.ep-page{margin:0;background:transparent;color:var(--text);padding:1px 12px 24px;transition:color 200ms ease}
.ep-main{max-width:760px;margin:28px auto;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:26px;transition:background-color 200ms ease,border-color 200ms ease,box-shadow 200ms ease}
.ep h1{font-size:21px;margin:0;font-weight:700;line-height:1.35}
.ep h2{font-size:18px;margin:0 0 8px;font-weight:700;line-height:1.4}
.ep h3{font-size:14px;margin:0 0 8px;font-weight:700}
.ep p{margin:6px 0 14px}
.ep .ep-muted,.ep small{color:var(--muted)}
.ep small{font-size:12px}
.ep .ep-row{display:flex;align-items:center;gap:12px}
.ep .ep-between{justify-content:space-between}
.ep .ep-panel{border:1px solid var(--line);border-radius:10px;padding:17px;margin:14px 0;transition:background-color 200ms ease,border-color 200ms ease}
.ep .ep-soft{background:var(--soft);border-radius:8px;padding:13px;transition:background-color 200ms ease}
.ep .ep-note{background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-border);border-radius:8px;padding:12px;margin:14px 0;transition:background-color 200ms ease,border-color 200ms ease,color 200ms ease}
.ep .ep-note p{margin:6px 0 14px}
.ep .ep-note p:last-child{margin-bottom:0}
.ep button,.ep select,.ep input{font:inherit}
.ep button{cursor:pointer;border:1px solid var(--line-strong);background:var(--surface);color:var(--text);border-radius:8px;padding:8px 14px;line-height:1.5;transition:background-color 130ms ease,border-color 130ms ease,color 130ms ease,opacity 150ms ease,transform 100ms ease}
.ep button:hover:enabled{background:color-mix(in srgb,var(--text) 6%,var(--surface))}
.ep button:active:enabled{transform:translateY(1px)}
.ep button.ep-primary{background:var(--btn-fill);border-color:var(--btn-fill);color:var(--btn-ink);font-weight:500}
.ep button.ep-primary:hover:enabled{background:var(--btn-fill-hover);border-color:var(--btn-fill-hover)}
.ep button.ep-primary:active:enabled{background:var(--btn-fill-hover);border-color:var(--btn-fill-hover)}
.ep button:disabled{opacity:.45;cursor:not-allowed}
.ep button:focus-visible,.ep a:focus-visible,.ep input:focus-visible{outline:2px solid var(--focus-ring);outline-offset:2px}
.ep-header{transition:color 200ms ease}
.ep-ver{font-size:12px;font-weight:400;color:var(--muted);margin-left:2px}
.ep-nav{display:flex;gap:24px;border-bottom:1px solid var(--line);margin:19px 0;position:relative;transition:border-color 200ms ease}
.ep-nav button{border:0;border-radius:0;padding:10px 0;color:var(--muted);background:transparent;position:relative;transition:color 180ms ease}
.ep-nav button:hover:enabled{background:transparent;color:var(--text)}
.ep-nav button.active{color:var(--brand);font-weight:600}
.ep-underline{position:absolute;left:0;bottom:-1px;height:2px;background:var(--brand);border-radius:2px;transition:transform 220ms cubic-bezier(.22,.61,.36,1),width 220ms cubic-bezier(.22,.61,.36,1),opacity 150ms ease;pointer-events:none}
.ep-view{animation:ep-view-in 220ms cubic-bezier(.22,.61,.36,1) both}
.ep-view-prep{animation:ep-view-prep 230ms cubic-bezier(.22,.61,.36,1) both}
.ep-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.ep-metrics strong{display:block;font-size:21px;font-weight:600;line-height:1.45}
.ep-path{overflow-wrap:anywhere;font:12px/1.6 Consolas,monospace}
.ep-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid var(--line);padding-top:16px;margin-top:20px;transition:border-color 200ms ease}
.ep-good{color:var(--good)}
.ep-warn-text{color:var(--warn)}
.ep-bad{color:var(--bad)}
.ep-line{border-top:1px solid var(--line);padding:9px 0;display:flex;align-items:center;justify-content:space-between;gap:12px;transition:border-color 200ms ease}
.ep-line:first-of-type{border-top:0}
.ep-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.ep-section-head p{margin:3px 0 0}
.ep-history{display:flex;flex-direction:column;gap:12px;max-height:min(648px,72vh);overflow-y:auto;overscroll-behavior:contain;margin:14px 0;padding:2px 4px 2px 0;scrollbar-width:thin;scrollbar-color:var(--line) transparent;border-radius:10px}
.ep-history>.ep-panel{margin:0;flex:0 0 auto}
.ep-history:focus-visible{outline:2px solid var(--focus-ring);outline-offset:2px}
.ep-help-list{margin:0;padding-left:22px}
.ep-help-list li{margin:8px 0}
.ep-tag{font-size:12px;color:var(--muted);background:var(--soft);padding:3px 8px;border-radius:20px;white-space:nowrap;transition:background-color 200ms ease,color 200ms ease}
.ep .ep-inline-link{border:0;background:none;color:color-mix(in srgb,var(--brand) 80%,var(--text));padding:0;border-radius:3px}
.ep .ep-inline-link:hover:enabled{background:none;text-decoration:underline}
.ep .ep-inline-link:active:enabled{transform:none}
.ep-auth{display:flex;align-items:flex-start;gap:9px;cursor:pointer;user-select:none;padding:2px 0}
.ep-auth input{width:16px;height:16px;margin:3px 0 0;accent-color:var(--btn-fill);cursor:pointer;flex-shrink:0;transition:transform 150ms ease}
.ep-auth input:checked{animation:ep-check-pop 180ms ease-out}
.ep-auth-mark{transition:opacity 160ms ease}
.ep-copy-btn{min-width:104px;justify-content:center}
.ep-copy-btn.ep-copied{color:var(--good);border-color:var(--good)}
.ep-checks{display:grid;gap:2px}
.ep-check{display:grid;grid-template-columns:16px 1fr;gap:6px;align-items:start;animation:ep-check-in 220ms cubic-bezier(.22,.61,.36,1) both}
.ep-check-detail{display:block;font-size:12px;line-height:1.5;margin-top:1px}
.ep-pulse{animation:ep-pulse 1.25s ease-in-out infinite}
.ep-status-note{margin-top:12px}
@keyframes ep-view-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@keyframes ep-view-prep{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}
@keyframes ep-check-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes ep-check-pop{0%{transform:scale(.88)}60%{transform:scale(1.06)}100%{transform:scale(1)}}
@keyframes ep-pulse{0%,100%{opacity:1}50%{opacity:.45}}
@media(max-width:600px){.ep-page{padding:1px 4px 16px}.ep-main{margin:8px auto;padding:16px}.ep-metrics strong{font-size:17px}.ep-foot{flex-wrap:wrap}.ep-nav{gap:18px}.ep-history{max-height:min(792px,72vh)}}
@media(prefers-reduced-motion:reduce){.ep *,.ep *::before,.ep *::after{animation:none!important;transition:none!important}}
`;

    const PROMPT='请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。';
    const fmtBytes=n=>typeof n!=='number'||!Number.isFinite(n)||n<0?'':n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?(n/1024).toFixed(0)+' KB':n+' B';
    const fmtCount=n=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('en-US'):'';
    const fmtTime=ms=>{try{const d=new Date(ms),p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;}catch{return ''}};
    const baseName=value=>typeof value==='string'?value.split(/[\\/]/).filter(Boolean).pop()||'':'';
    const dirName=value=>{if(typeof value!=='string'||!value)return '';const t=value.replace(/[\\/]+$/,'');const i=Math.max(t.lastIndexOf('\\'),t.lastIndexOf('/'));return i<=0?t:t.slice(0,i);};

    function clientPreferences(){
      let comfort;try{comfort=JSON.parse(localStorage.getItem('dsh-chat-comfort.settings.v1')||'null');}catch{}
      return {'dsh-chat-comfort.settings.v1':{enabled:typeof comfort?.enabled==='boolean'?comfort.enabled:true,density:comfort?.density==='compact'?'compact':'comfortable'}};
    }

    async function writeClipboard(text){
      try{await navigator.clipboard.writeText(text);return true}
      catch{
        try{
          const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();
          const ok=document.execCommand('copy');area.remove();return ok;
        }catch{return false}
      }
    }

    const checkMark=status=>status==='ok'?'✓':status==='warning'?'!':'✕';
    const checkClass=status=>status==='ok'?'ep-good':status==='warning'?'ep-warn-text':'ep-bad';

    function copyButton(text,label,copied,onCopy){
      const shown=copied==='ok'?'已复制':copied==='fail'?'复制失败':label;
      return h('button',{type:'button',className:`ep-copy-btn ${copied==='ok'?'ep-copied':''}`.trim(),onClick:()=>onCopy(text)},shown);
    }

    function Guide(copied,onCopy){
      return h('div',{className:'ep-panel'},
        h('h3',null,'如何使用备份'),
        h('p',{className:'ep-muted'},'无需安装恢复器，也无需提前安装本插件。'),
        h('ol',{className:'ep-help-list'},
          h('li',null,'将完整备份文件夹复制到目标电脑。'),
          h('li',null,'打开 DeepSeek Harness，将备份文件夹路径提供给 Agent。'),
          h('li',null,'发送以下指令，由 Agent 检查环境并完成恢复。')),
        h('div',{className:'ep-soft'},PROMPT),
        h('p',null,copyButton(PROMPT,'复制恢复指令',copied,onCopy)));
    }

    function outcomeLabel(r){
      if(!r)return '';
      if(r.outcome==='success')return r.details?.verified===true||r.verified===true?'✓ 校验通过':'完整性未确认';
      if(r.outcome==='cancelled')return '已取消';
      if(r.outcome==='failed')return '备份失败';
      return '结果未确认';
    }
    function taskTitle(task){
      if(!task)return '';
      if(task.phase==='waiting')return '等待 DSH 正常退出';
      if(['exit-verified','scanning','checking-dependencies'].includes(task.phase))return '正在环境检查';
      if(task.phase==='writing')return '正在复制文件';
      if(task.phase==='verifying')return '正在校验';
      if(task.result?.outcome==='success')return '环境备份已完成';
      if(task.phase==='failed')return task.error==='BACKUP_ABORTED'?'已取消':'备份失败';
      return task.record==='corrupt'?'任务记录损坏':'正在处理';
    }

    function Section(){
      const [view,setView]=React.useState('home');
      const [defaults,setDefaults]=React.useState(null);
      const [loading,setLoading]=React.useState(false);
      const [busy,setBusy]=React.useState(false);
      const [message,setMessage]=React.useState('');
      const [tone,setTone]=React.useState('unknown');
      const [prep,setPrep]=React.useState(null);
      const [preflight,setPreflight]=React.useState(null);
      const [authorized,setAuthorized]=React.useState(false);
      const [pickerBusy,setPickerBusy]=React.useState(false);
      const [copied,setCopied]=React.useState('idle');
      const copyTimer=React.useRef(null);
      const inFlight=React.useRef(false);
      const prepSeq=React.useRef(0);
      const preflightAbort=React.useRef(null);
      const navRef=React.useRef(null);
      const tabRefs=React.useRef({});
      const [underline,setUnderline]=React.useState({left:0,width:0,ready:false});

      const onCopy=async text=>{
        const ok=await writeClipboard(text);
        setCopied(ok?'ok':'fail');
        if(copyTimer.current)clearTimeout(copyTimer.current);
        copyTimer.current=setTimeout(()=>setCopied('idle'),1400);
      };

      const load=React.useCallback(async({silent=false}={})=>{
        if(!silent)setLoading(true);
        try{const r=await fetch(`${API}/defaults`,{cache:'no-store'});if(!r.ok)throw Error();setDefaults(await r.json());}
        catch{setDefaults(prev=>prev??{unavailable:true});}
        finally{if(!silent)setLoading(false);}
      },[]);
      React.useEffect(()=>{load();},[load]);

      const overview=defaults?.taskOverview;
      const current=overview?.current??null;
      const history=overview?.history??[];
      const succeeded=current?.result?.outcome==='success'&&current?.result?.verified===true;

      React.useEffect(()=>{
        if(!current||succeeded)return;
        const timer=setInterval(()=>{if(!document.hidden)load({silent:true});},3000);
        return()=>clearInterval(timer);
      },[current?.id,current?.phase,succeeded,load]);

      // Sliding underline follows the real tab buttons without forcing a reflow.
      const measureTabs=React.useCallback(()=>{
        const active=view==='records'?'records':view==='home'?'home':null;
        if(!active){setUnderline(prev=>prev.ready?{left:0,width:0,ready:false}:prev);return;}
        const node=tabRefs.current[active],nav=navRef.current;
        if(!node||!nav)return;
        const nr=node.getBoundingClientRect?node.getBoundingClientRect():null,pr=nav.getBoundingClientRect?nav.getBoundingClientRect():null;
        if(!nr||!pr||!node.offsetWidth)return;
        const left=(node.offsetLeft!==undefined?node.offsetLeft:nr.left-pr.left);
        const width=node.offsetWidth||nr.width;
        setUnderline(prev=>prev.left===left&&prev.width===width&&prev.ready?prev:{left,width,ready:true});
      },[view]);
      React.useEffect(()=>{measureTabs();const id=setTimeout(measureTabs,60);return()=>clearTimeout(id);},[measureTabs,defaults]);
      React.useEffect(()=>{
        if(typeof window==='undefined'||typeof window.addEventListener!=='function')return;
        const onResize=()=>measureTabs();
        window.addEventListener('resize',onResize);
        return()=>window.removeEventListener('resize',onResize);
      },[measureTabs]);

      const cancelPreflight=()=>{
        prepSeq.current+=1;
        if(preflightAbort.current){try{preflightAbort.current.abort();}catch{}preflightAbort.current=null;}
      };

      const runPreflight=async(directory,folderName)=>{
        cancelPreflight();
        if(!directory||!folderName){setPreflight({state:'idle',result:null,error:''});return;}
        const seq=prepSeq.current;
        const controller=typeof AbortController==='function'?new AbortController():null;
        preflightAbort.current=controller;
        setPreflight({state:'loading',result:null,error:''});
        try{
          const response=await fetch(`${API}/preflight`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory,folderName,clientPreferences:clientPreferences()}),cache:'no-store',...(controller?{signal:controller.signal}:{})});
          const payload=await response.json();
          if(seq!==prepSeq.current)return;
          if(!response.ok||!payload.ok){
            setPreflight({state:'error',result:null,error:labels[payload.code||payload.error]||`预检未完成（${payload.code||payload.error||response.status}）。`});
            return;
          }
          setPreflight({state:'done',result:payload.preflight,error:''});
        }catch(error){
          if(seq!==prepSeq.current||error?.name==='AbortError')return;
          setPreflight({state:'error',result:null,error:'预检结果未确认，请重试。'});
        }
      };

      const createBackup=()=>{
        const suggestion=defaults?.suggestedFolder||'';
        const directory=suggestion?dirName(suggestion):(defaults?.directory||'');
        const folderName=baseName(suggestion);
        setAuthorized(false);setMessage('');setTone('unknown');
        setPrep({directory,folderName,target:suggestion});
        setView('prep');
        if(directory&&folderName)runPreflight(directory,folderName);
        else setPreflight({state:'idle',result:null,error:''});
      };

      const chooseFolder=async()=>{
        if(pickerBusy||busy)return;
        setPickerBusy(true);setMessage('');setTone('unknown');
        try{
          const response=await fetch(`${API}/choose-folder`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({initialDirectory:prep?.directory||defaults?.directory||''}),cache:'no-store'});
          const payload=await response.json();
          if(!response.ok||!payload.ok){
            if(payload.cancelled)return;
            setMessage(labels[payload.code||payload.error]||`无法选择文件夹（${payload.code||payload.error||response.status}）。`);
            setTone('error');return;
          }
          const target=payload.suggestedFolder||'';
          const directory=payload.directory||dirName(target);
          const folderName=baseName(target);
          setAuthorized(false);
          setPrep({directory,folderName,target});
          runPreflight(directory,folderName);
        }catch{setMessage('无法选择文件夹，请重试。');setTone('error');}
        finally{setPickerBusy(false);}
      };

      const launch=async()=>{
        if(inFlight.current||busy||!authorized||!preflight||preflight.state!=='done'||!preflight.result?.ok||!prep?.directory||!prep?.folderName)return;
        inFlight.current=true;setBusy(true);setMessage('');setTone('unknown');
        try{
          const response=await fetch(`${API}/cold-backup`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:prep.directory,folderName:prep.folderName,authorized:true,clientPreferences:clientPreferences()}),cache:'no-store'});
          const payload=await response.json();
          if(payload.cancelled){setMessage('已取消，没有创建备份任务；DSH 继续运行。');setTone('unknown');return;}
          if(!response.ok||!payload.ok){
            setMessage(labels[payload.code||payload.error]||`未启动备份（${payload.code||payload.error||response.status}）。请检查位置与权限。`);
            setTone('error');return;
          }
          setMessage('');setAuthorized(false);setView('home');
          await load({silent:true});
        }catch{setMessage('交接结果未确认。请先查看独立助手窗口；不要重复创建任务。');setTone('error');}
        finally{inFlight.current=false;setBusy(false);}
      };

      const openFolder=async taskId=>{
        try{
          const response=await fetch(`${API}/open-folder`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskId}),cache:'no-store'});
          const payload=await response.json();
          if(!response.ok||!payload.ok){
            setMessage(labels[payload.code||payload.error]||'无法打开该备份文件夹。');
            setTone('error');
          }
        }catch{setMessage('无法打开该备份文件夹。');setTone('error');}
      };

      const checkStale=async()=>{
        if(inFlight.current)return;inFlight.current=true;setBusy(true);
        try{
          const response=await fetch(`${API}/recover-cold-task`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({}),cache:'no-store'});
          const payload=await response.json();
          setMessage(labels[payload.code||payload.error]||`检查结果：${payload.code||payload.error||response.status}`);
          setTone(payload.ok?'ok':'error');
          await load({silent:true});
        }catch{setMessage('检查结果未确认，请保留现场。');setTone('error');}
        finally{inFlight.current=false;setBusy(false);}
      };

      const allTasks=[current,...history].filter(Boolean);
      const seenIds=new Set();
      const recordTasks=allTasks.filter(task=>{
        if(!task.result||seenIds.has(task.id))return false;
        seenIds.add(task.id);return true;
      });
      const latestResultTask=allTasks.find(task=>task.result)||null;
      const latestResult=latestResultTask?.result||null;
      const profileName=baseName(defaults?.profileDirectory)||'—';

      const recentPanel=()=>{
        if(current&&!current.result){
          return h('div',{className:'ep-panel'},
            h('div',{className:'ep-section-head'},h('h3',null,'最近一次备份'),h('button',{type:'button',className:'ep-inline-link',onClick:()=>setView('records')},'查看全部')),
            h('div',{className:'ep-row ep-between'},h('span',null,taskTitle(current)),h('small',null,'任务进行中')),
            h('small',null,'进度与结果将在独立备份助手中显示。'));
        }
        if(latestResult){
          const r=latestResult;
          const good=r.outcome==='success'&&(r.details?.verified===true||r.verified===true);
          const status=good?'✓ 完整性校验通过':outcomeLabel(r);
          const metrics=[r.bytes?fmtBytes(r.bytes):'',r.files!=null?`${fmtCount(r.files)} 个文件`:''].filter(Boolean).join(' · ');
          return h('div',{className:'ep-panel'},
            h('div',{className:'ep-section-head'},h('h3',null,'最近一次备份'),h('button',{type:'button',className:'ep-inline-link',onClick:()=>setView('records')},'查看全部')),
            h('div',{className:'ep-row ep-between'},h('span',{className:good?'ep-good':r.outcome==='success'?'ep-muted':'ep-bad'},status),h('small',null,metrics)),
            h('small',null,`${latestResultTask===current?'当前任务':'最近记录'}${r.completedAt?' · '+fmtTime(r.completedAt):''}`));
        }
        return h('div',{className:'ep-panel'},
          h('div',{className:'ep-section-head'},h('h3',null,'最近一次备份'),h('button',{type:'button',className:'ep-inline-link',onClick:()=>setView('records')},'查看全部')),
          h('p',{className:'ep-muted',style:{marginBottom:0}},'暂无备份记录'),
          h('small',null,'完成备份后可在这里查看最近一次备份。'));
      };

      const homePage=h('div',{className:'ep-view',key:'home'},
        h('div',{className:'ep-row ep-between'},
          h('div',null,h('strong',null,profileName),h('br'),h('small',null,'当前 Profile')),
          h('span',{className:'ep-tag'},'本地环境')),
        h('div',{className:'ep-panel'},
          h('h2',null,'完整环境备份'),
          h('p',{className:'ep-muted'},'将会话、用户资料、Agent 指令、插件及配置保存为 Agent 可直接读取的环境文件夹。'),
          h('button',{type:'button',className:'ep-primary',onClick:createBackup,disabled:busy||loading},'创建备份'),
          h('p',null,h('small',null,'备份前先检查环境与保存位置；正式备份需要正常退出 DSH。'))),
        h('div',{className:'ep-note'},defaults?.privateWarning||'备份会过滤已识别的凭据配置，但仍可能包含私人会话、用户资料及插件数据。请妥善保管，不要公开分享。'),
        recentPanel(),
        h('p',{className:'ep-muted'},'备份完成后，将备份文件夹提供给目标环境的 Agent，即可按需恢复。',
          h('button',{type:'button',className:'ep-inline-link',onClick:()=>setView('records')},'查看记录与帮助 →')));

      const recordPanels=recordTasks.map(task=>{
        const r=task.result;
        const good=r.outcome==='success'&&(r.details?.verified===true||r.verified===true);
        const status=outcomeLabel(r);
        const meta=[r.completedAt?fmtTime(r.completedAt):'',r.bytes?fmtBytes(r.bytes):'',r.sessions!=null?`${r.sessions} 个会话`:''].filter(Boolean).join(' · ');
        return h('div',{className:'ep-panel',key:task.id},
          h('div',{className:'ep-row ep-between'},h('strong',null,'完整环境备份'),h('span',{className:good?'ep-good':r.outcome==='success'?'ep-muted':'ep-bad'},status)),
          h('p',null,[r.completedAt?fmtTime(r.completedAt):'',r.bytes?fmtBytes(r.bytes):'',r.sessions!=null?`${r.sessions} 个会话`:''].filter(Boolean).join(' · ')),
          h('div',{className:'ep-soft ep-path'},r.target||task.id),
          r.outcome==='success'?h('p',null,h('button',{type:'button',onClick:()=>openFolder(task.id)},'打开文件夹')):null,
          task.error?h('small',null,`错误码 ${task.error}`):null);
      });

      const recordsPage=h('div',{className:'ep-view',key:'records'},
        h('div',{className:'ep-section-head'},h('div',null,
          h('h2',null,'记录与帮助'),
          h('p',{className:'ep-muted'},'查看最近 5 次备份记录，了解如何在目标环境中恢复。'))),
        recordPanels.length?h('div',{className:'ep-history',tabIndex:0,'aria-label':'备份历史记录'},recordPanels):h('div',{className:'ep-panel'},h('p',{className:'ep-muted',style:{marginBottom:4}},'暂无备份记录'),h('small',null,'完成备份后，可在这里查看备份位置及完整性状态。')),
        (overview?.state==='lock-present'||overview?.state==='corrupt')
          ?h('div',{className:'ep-note'},h('strong',null,'任务锁'),
              h('p',null,'检测到未结束或无法确认的任务锁。若独立助手已关闭且没有运行的备份，可检查一次；不能证明安全时不会解锁。'),
              h('div',null,h('button',{type:'button',onClick:checkStale,disabled:busy},'检查异常任务')))
          :null,
        Guide(copied,onCopy),
        h('div',{className:'ep-note'},h('strong',null,'注意'),
          h('p',null,'备份可能包含私人会话、附件及第三方插件数据，请妥善保管。目标环境中的 API Key 等凭据需要重新配置。')));

      const result=preflight?.result||null;
      const estimate=result?.estimate||null;
      const known=estimate?.known===true;
      const sizeValue=known?`约 ${fmtBytes(estimate.bytes)}`:'未知';
      const filesValue=known?`约 ${fmtCount(estimate.files)}`:'未知';
      const sessionsValue=estimate&&typeof estimate.sessions==='number'?fmtCount(estimate.sessions):'未知';
      const canLaunch=authorized&&preflight?.state==='done'&&result?.ok===true&&!busy;

      const categories=result?.categories||[
        {id:'sessions',label:'历史会话与附件',known:false},
        {id:'plugins',label:'插件及持久化数据',known:false},
        {id:'user',label:'用户配置、Agent 指令、Memory、Skills 与工作区数据',known:false}
      ];
      const preflightBody=(()=>{
        if(preflight?.state==='loading')return h('div',{className:'ep-checks'},h('div',{className:'ep-check ep-pulse'},h('span',null,'…'),h('span',null,'正在执行只读预检…')));
        if(preflight?.state==='error')return h('div',{className:'ep-bad'},preflight.error||'预检未完成，请重试。');
        if(preflight?.state!=='done'||!result)return h('div',{className:'ep-muted'},'请选择保存位置后进行只读预检。');
        return h('div',{className:'ep-checks',key:result.checkedAt||'result'},
          result.checks.map((item,index)=>h('div',{key:item.id||index,className:`ep-check ${checkClass(item.status)}`,style:{animationDelay:`${Math.min(index,5)*45}ms`}},
            h('span',null,checkMark(item.status)),
            h('span',null,
              h('span',null,item.label),
              item.detail?h('small',{className:'ep-check-detail'},item.detail):null))),
          (result.warnings||[]).map((warning,index)=>h('div',{key:'w-'+(warning.code||index),className:`ep-check ep-warn-text`,style:{animationDelay:`${Math.min(result.checks.length+index,8)*45}ms`}},
            h('span',null,'!'),
            h('span',null,
              h('span',null,warning.message),
              warning.detail?h('small',{className:'ep-check-detail'},warning.detail):null))));
      })();

      const prepPage=h('div',{className:'ep-view ep-view-prep',key:'prep'},
        h('div',{className:'ep-section-head'},h('div',null,
          h('h2',null,'备份准备'),
          h('p',{className:'ep-muted'},'预检为快速只读检查，立即完成；DSH 完全退出后仍会执行正式盘点与校验。')),
          h('span',{className:'ep-tag'},'准备阶段')),
        h('div',{className:'ep-panel'},
          h('div',{className:'ep-row ep-between'},h('h3',null,'保存位置'),
            h('button',{type:'button',onClick:chooseFolder,disabled:pickerBusy||busy||loading},pickerBusy?'正在选择…':'选择文件夹')),
          h('div',{className:'ep-soft ep-path'},prep?.target||'请选择保存位置'),
          h('small',null,'预检不会修改源数据，也不会提前创建备份文件夹。')),
        h('div',{className:'ep-panel'},
          h('h3',null,'预计备份范围'),
          h('div',{className:'ep-metrics'},
            h('div',null,h('strong',null,sizeValue),h('small',null,'预计大小')),
            h('div',null,h('strong',null,filesValue),h('small',null,'预计文件')),
            h('div',null,h('strong',null,sessionsValue),h('small',null,'会话'))),
          categories.map(cat=>h('div',{className:'ep-line',key:cat.id},
            h('span',null,cat.label),
            cat.known===false||!result?h('small',null,'未知'):null)),
          h('small',null,'预检只做快速目录计数；预计大小与文件数在正式备份完整盘点时统计，结果以正式备份为准。')),
        h('div',{className:'ep-panel'},
          h('h3',null,'预检结果'),
          preflightBody,
          h('small',{style:{display:'block',marginTop:8}},'预检为只读操作，不会修改源数据或提前创建正式备份。')),
        h('div',{className:'ep-note'},
          h('strong',null,'备份前须知'),
          h('p',null,'请保存未完成的工作，并停止相关外部数据库及其他写入程序。启动助手后，须通过菜单或托盘正常退出所有 DSH 实例。人工确认不能绕过进程检测。'),
          h('p',null,'备份可能包含私人数据；已识别凭据配置将被过滤。不会覆盖已有备份。文件校验不等于恢复验证。')),
        message?h('div',{className:'ep-note ep-status-note',role:'status','aria-live':'polite'},message):null,
        h('label',{className:'ep-auth'},
          h('input',{type:'checkbox',checked:authorized,onChange:event=>setAuthorized(event.target.checked)}),
          h('span',null,'我已了解上述事项，并明确授权本次完整离线环境备份。')),
        h('div',{className:'ep-foot'},
          h('button',{type:'button',onClick:()=>{if(!busy){cancelPreflight();setView('home');setMessage('');setPreflight(null);setAuthorized(false);}}},'取消'),
          h('button',{type:'button',className:'ep-primary',disabled:!canLaunch,onClick:launch},busy?'正在启动…':'启动备份助手')));

      const tabs=[['home','备份'],['records','记录与帮助']];
      const onTabKey=(event,index)=>{
        let next;
        if(event.key==='ArrowRight')next=(index+1)%tabs.length;
        else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
        else if(event.key==='Home')next=0;
        else if(event.key==='End')next=tabs.length-1;
        else return;
        event.preventDefault();if(view==='prep')cancelPreflight();setView(tabs[next][0]);const target=tabs[next][0];setTimeout(()=>{const node=tabRefs.current[target];if(node&&node.focus)node.focus();},0);
      };
      const activeTab=view==='prep'?null:view;
      const sideNotes=[];
      if(message&&view!=='prep')sideNotes.push(h('div',{key:'msg',className:'ep-note',role:'status','aria-live':'polite'},message));
      if(!defaults&&loading)sideNotes.push(h('div',{key:'loading',className:'ep-soft ep-path'},'正在读取当前环境…'));

      return h('section',{className:'ep','aria-label':'环境备份'},
        h('style',null,css),
        h('div',{className:'ep-page'},
          h('main',{className:'ep-main'},
            h('header',{className:'ep-row ep-between ep-header'},
              h('div',null,
                h('h1',null,'环境备份 ',h('small',{className:'ep-ver'},defaults?.version||'0.8.4')),
                h('p',{className:'ep-muted',style:{margin:'6px 0 0'}},'尽可能完整地备份，按你的意愿恢复。'))),
            h('nav',{className:'ep-nav',role:'tablist','aria-label':'环境备份页面',ref:navRef},
              tabs.map(([name,label],index)=>h('button',{
                key:name,ref:node=>{tabRefs.current[name]=node;},id:`ep-tab-${name}`,type:'button',role:'tab','aria-selected':activeTab===name,
                className:activeTab===name?'active':'','aria-controls':`ep-panel-${name}`,tabIndex:activeTab===name||(activeTab===null&&index===0)?0:-1,
                onClick:()=>{if(view==='prep'&&name!==view)cancelPreflight();setView(name);},onKeyDown:event=>onTabKey(event,index)
              },label)),
              h('span',{className:'ep-underline','aria-hidden':true,style:{width:`${underline.width}px`,transform:`translateX(${underline.left}px)`,opacity:underline.ready?1:0}})),
            h('div',{id:`ep-panel-${view}`,role:'tabpanel','aria-labelledby':view==='prep'?'ep-tab-home':`ep-tab-${view}`},
              view==='prep'?prepPage:view==='records'?recordsPage:homePage),
            sideNotes.length?h('div',{style:{marginTop:12}},sideNotes):null)));
    }

    return {inject:['slots'],apply(ctx){ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section',id:'environment-packer',order:60,label:'环境备份'},Section));}};
  }
});
