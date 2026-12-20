window.__ModuleLoader__.load({
  id:'dsh-environment-packer',
  factory(require) {
    const React=require('react'),h=React.createElement;
    const API='/plugins/dsh-environment-packer';

    const labels={
      TARGET_EXISTS:'目标文件夹已存在，请重新选择；没有覆盖任何内容。',
      COLD_TASK_ACTIVE:'存在未结束的任务锁。请查看独立助手；若任务已结束，请在“备份记录”中检查异常任务。',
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
      COLD_CONFIRM_TIMEOUT:'确认窗口等待超时，未创建备份任务。',
      COLD_CONFIRM_FAILED:'确认窗口未正常完成，未创建备份任务。',
      TARGET_PARENT_MISSING:'目标文件夹不存在，请重新选择。',
      TARGET_DIRECTORY_MISSING:'目标文件夹不存在，请重新选择。',
      TARGET_DIRECTORY_NOT_FOLDER:'请选择文件夹，而不是文件。',
      TARGET_VOLUME_FULL:'目标磁盘空间不足。',
      TARGET_VOLUME_NOT_WRITABLE:'目标位置不可写，请更换位置。',
      TARGET_VOLUME_NO_ACL:'目标位置不允许设置专用权限，请更换位置。',
      TARGET_PATH_TOO_LONG:'备份路径过长，请选择更短的路径。',
      TARGET_NAME_EXHAUSTED:'同名文件夹过多，请更换位置。',
      BACKUP_FOLDER_MISSING:'该备份文件夹已被移动或删除。',
      COLD_WINDOWS_REQUIRED:'离线备份助手目前仅支持 Windows。',
      HOT_BACKUP_DISABLED:'运行中备份已停用，请使用离线备份。',
      CLIENT_PREFERENCE_INVALID:'客户端偏好数据格式不合法，未创建任务。请刷新后重试。'
    };

    const css=`
.ep{font:inherit;color:var(--dsw-alias-label-primary,CanvasText);line-height:1.6;min-width:0;container:packer / inline-size;
  --ep-muted:var(--dsw-alias-label-secondary,GrayText);--ep-subtle:var(--dsw-alias-label-tertiary,GrayText);
  --ep-line:var(--dsw-alias-border-l2,ButtonBorder);--ep-layer:var(--dsw-alias-bg-layer-2,Canvas);
  --ep-base:var(--dsw-alias-bg-base,Canvas);--ep-accent:var(--dsw-alias-brand-primary,Highlight);
  --ep-warn:var(--dsw-alias-state-warn-primary,CanvasText);--ep-ok:var(--dsw-alias-state-success-primary,CanvasText);
  --ep-error:var(--dsw-alias-state-error-primary,CanvasText);--ep-radius:12px}
.ep *{box-sizing:border-box}.ep h2,.ep h3,.ep p{margin:0}
.ep h2{font-size:1.29em;font-weight:600}.ep h3{font-size:1em;font-weight:600}
.ep header{padding:1.2em 0 0}.ep .ep-version{font-size:.64em;font-weight:400;color:var(--ep-subtle);margin-inline-start:.6em}
.ep .ep-sub{font-size:.86em;color:var(--ep-muted);margin-top:.35em}
.ep .ep-small{font-size:.79em;color:var(--ep-subtle)}
.ep .ep-path{font-family:var(--ds-font-family-code,monospace);overflow-wrap:anywhere;font-size:.86em}
.ep svg{width:1.25em;height:1.25em;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;vertical-align:middle}
.ep button,.ep input{font:inherit;color:inherit}
.ep button{display:inline-flex;gap:.5em;justify-content:center;align-items:center;padding:.5em 1em;min-height:2.6em;border:1px solid var(--ep-line);border-radius:10px;background:transparent;cursor:pointer;line-height:1.5;transition:background 120ms,border-color 120ms}
.ep button:hover:enabled{background:var(--dsw-alias-interactive-bg-hover,ButtonFace)}
.ep button:disabled{opacity:.5;cursor:not-allowed}
.ep button.ep-primary{background:var(--ep-accent);color:var(--dsw-alias-bg-base,Canvas);border-color:transparent;font-weight:500;padding:.65em 1.1em}
.ep button.ep-primary:hover:enabled{filter:brightness(.96)}
.ep button.ep-link{min-height:0;border:0;border-radius:3px;padding:0;color:var(--ep-accent);font-size:.86em;background:transparent}
.ep :is(button,summary):focus-visible{outline:2px solid var(--dsw-focus-ring-color,Highlight);outline-offset:3px}
.ep .ep-tabs{display:flex;gap:1.6em;border-bottom:1px solid var(--ep-line);margin:1.2em 0 1.3em}
.ep .ep-tabs button{font-size:.86em;position:relative;padding:0 0 .8em;min-height:0;border:0;border-radius:0;background:transparent;color:var(--ep-muted)}
.ep .ep-tabs button[aria-selected=true]{color:inherit;font-weight:600}
.ep .ep-tabs button[aria-selected=true]:after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:2px;background:currentColor}
.ep .ep-card{border:1px solid var(--ep-line);border-radius:var(--ep-radius);padding:1.3em;background:var(--ep-base);margin-bottom:.9em}
.ep .ep-row{display:flex;align-items:center;gap:.9em}
.ep .ep-grow{flex:1;min-width:0}
.ep .ep-between{justify-content:space-between}
.ep .ep-icon{display:grid;place-items:center;width:2.6em;height:2.6em;border:1px solid var(--ep-line);border-radius:10px;color:var(--ep-muted);flex-shrink:0;background:var(--ep-layer)}
.ep .ep-icon.ep-big{width:3.4em;height:3.4em;color:var(--ep-accent);background:var(--ep-base)}
.ep .ep-icon.ep-big svg{width:1.9em;height:1.9em}
.ep .ep-accent{color:var(--ep-accent)}.ep .ep-ok{color:var(--ep-ok)}.ep .ep-muted{color:var(--ep-muted)}
.ep .ep-profile{padding:.85em 1em;background:var(--ep-layer)}
.ep .ep-pill{font-size:.79em;padding:.2em .6em;border-radius:20px;color:var(--ep-muted);background:var(--ep-layer)}
.ep .ep-actions{display:flex;align-items:center;gap:.8em;flex-wrap:wrap;margin-top:1.1em}
.ep .ep-flow{border-top:1px solid var(--ep-line);margin-top:1.15em;padding-top:.75em;color:var(--ep-muted);font-size:.79em}
.ep .ep-warn{display:flex;gap:.6em;border-radius:10px;padding:.8em 1em;margin:0 0 .9em;font-size:.86em;
  background:color-mix(in srgb,var(--ep-warn) 8%,var(--ep-base));color:var(--ep-muted);border:1px solid color-mix(in srgb,var(--ep-warn) 20%,var(--ep-line))}
.ep .ep-warn svg{color:var(--ep-warn);margin-top:.15em}
.ep .ep-steps{list-style:none;padding:0;margin:.9em 0;display:grid;gap:.6em}
.ep .ep-steps li{display:flex;gap:.7em;align-items:flex-start;font-size:.93em}
.ep .ep-num{display:grid;place-items:center;width:1.7em;height:1.7em;border-radius:50%;background:var(--ep-layer);flex-shrink:0;font-size:.79em}
.ep .ep-prompt{background:var(--ep-layer);border-radius:10px;padding:.9em;margin:.7em 0 .5em;font-size:.9em}
.ep .ep-copyrow{display:flex;justify-content:flex-end;margin-top:.5em}
.ep .ep-copyrow button{font-size:.79em;min-height:2.2em;padding:.35em .8em}
.ep .ep-status{padding:1em 1.1em;border:1px solid var(--ep-line);border-inline-start:3px solid var(--ep-subtle);border-radius:10px;background:var(--ep-layer)}
.ep .ep-status[data-tone=busy]{border-inline-start-color:var(--ep-accent)}
.ep .ep-status[data-tone=ok]{border-inline-start-color:var(--ep-ok)}
.ep .ep-status[data-tone=error]{border-inline-start-color:var(--ep-error)}
.ep .ep-resultrow{display:flex;justify-content:space-between;gap:1em;border-bottom:1px solid var(--ep-line);padding:.55em 0;font-size:.9em}
.ep .ep-resultrow:last-of-type{border:0}
.ep .ep-note{font-size:.79em;color:var(--ep-muted);margin-top:.7em}
.ep .ep-foot{display:flex;justify-content:space-between;align-items:center;gap:1em;padding:.9em 0 1.4em;color:var(--ep-muted);font-size:.79em;flex-wrap:wrap}
.ep details{padding:.9em 0;border-bottom:1px solid var(--ep-line);font-size:.93em}
.ep summary{cursor:pointer}.ep details>div{padding-top:.7em;color:var(--ep-muted);font-size:.92em}
.ep details>div p+p{margin-top:.5em}
.ep .ep-empty{text-align:center;padding:2.8em 1em;color:var(--ep-muted)}
.ep .ep-empty svg{width:2.4em;height:2.4em;color:var(--ep-subtle);margin-bottom:.5em}
.ep .ep-record{padding:.85em 1em;border:1px solid var(--ep-line);border-radius:10px;background:var(--ep-layer);margin-top:.6em}
.ep .ep-record strong{font-size:.93em;font-weight:600}
.ep .ep-record p{font-size:.79em;color:var(--ep-muted);margin-top:.25em}
.ep .ep-heading{display:flex;justify-content:space-between;align-items:center;gap:1em}
.ep .ep-side{display:flex;align-items:center;gap:.6em;flex-wrap:wrap}
@container packer (max-width:440px){.ep .ep-icon.ep-big{display:none}.ep .ep-actions{align-items:flex-start;flex-direction:column}.ep .ep-tabs{gap:1.1em}.ep button{max-width:100%;white-space:normal}}
@media(prefers-reduced-motion:reduce){.ep *{transition:none!important;animation:none!important}}
`;

    const shapes={
      folder:'M3 7V4h7l2 3h9v14H3z',
      folderDown:'M3 7V4h7l2 3h9v14H3z M12 10v6 m-2.5-2.5 2.5 2.5 2.5-2.5',
      warning:'m12 3 10 18H2z M12 9v4 m0 3.2v.1',
      chat:'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3h.5a8.5 8.5 0 0 1 8 8v.5z',
      copy:'M8 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2',
      clock:'M12 6v6l4 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
      check:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 m-9-3.5 2.8 3 4.2-5',
      chevron:'m9 5 7 7-7 7'
    };
    const icon=(name,cls)=>h('svg',{viewBox:'0 0 24 24','aria-hidden':true,className:cls},h('path',{d:shapes[name]||shapes.folder}));

    const PROMPT='请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。';
    const commandFor=folder=>`请读取「${folder}」中的 DSH 环境备份，根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。API Key 由我重新配置。`;
    const fmtBytes=n=>typeof n!=='number'||!Number.isFinite(n)||n<0?'':n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(0)+' KB':n+' B';
    const fmtTime=ms=>{try{const d=new Date(ms),p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;}catch{return ''}};
    const baseName=value=>typeof value==='string'?value.split(/[\\/]/).filter(Boolean).pop()||'':'';

    async function writeClipboard(text){
      try{await navigator.clipboard.writeText(text);return true}
      catch{
        try{
          const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();
          const ok=document.execCommand('copy');area.remove();return ok;
        }catch{return false}
      }
    }

    function CopyButton({text,label,onDone}){
      const [state,setState]=React.useState('idle');
      const run=async()=>{
        const ok=await writeClipboard(text);
        setState(ok?'ok':'fail');
        onDone?.(ok);
        setTimeout(()=>setState('idle'),1400);
      };
      return h('button',{type:'button',onClick:run},icon('copy'),state==='ok'?'已复制':state==='fail'?'复制失败':label);
    }

    function Guide({compact}){
      return h('section',{className:'ep-card'},
        h('div',{className:'ep-row'},icon('chat','ep-accent'),h('h3',null,'如何使用备份')),
        h('p',{className:'ep-sub'},'无需安装恢复器，也无需提前安装本插件。'),
        h('ol',{className:'ep-steps'},
          h('li',null,h('span',{className:'ep-num'},'1'),h('span',null,'将完整备份文件夹复制到目标电脑。')),
          h('li',null,h('span',{className:'ep-num'},'2'),h('span',null,'打开 DeepSeek Harness，将备份文件夹路径提供给 Agent。')),
          h('li',null,h('span',{className:'ep-num'},'3'),h('span',null,'发送以下指令，由 Agent 检查环境并完成恢复。'))),
        h('div',{className:'ep-prompt'},h('div',null,PROMPT),h('div',{className:'ep-copyrow'},h(CopyButton,{text:PROMPT,label:'复制恢复指令'}))),
        h('p',{className:'ep-small'},compact
          ?'Agent 将根据实际环境处理路径、版本及数据差异，仅在必要时向你询问。'
          :'Agent 将根据实际环境处理路径、版本及数据差异，仅在必要时向你询问。API Key 需要在目标环境重新配置。'));
    }

    function Section(){
      const [tab,setTab]=React.useState('backup');
      const [defaults,setDefaults]=React.useState(null);
      const [loading,setLoading]=React.useState(false);
      const [busy,setBusy]=React.useState(false);
      const [message,setMessage]=React.useState('');
      const [tone,setTone]=React.useState('unknown');
      const inFlight=React.useRef(false);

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
      const result=current?.result??null;
      const details=result?.details??null;
      const succeeded=result?.outcome==='success';

      // Keep the page in sync while a task runs in the independent assistant.
      React.useEffect(()=>{
        if(!current||succeeded)return;
        const timer=setInterval(()=>{if(!document.hidden)load({silent:true});},4000);
        return()=>clearInterval(timer);
      },[current?.id,current?.phase,succeeded,load]);

      const start=async()=>{
        if(inFlight.current)return;
        inFlight.current=true;setBusy(true);setMessage('请在文件夹选择窗口中选择保存位置，然后在确认窗口授权本次备份。');setTone('busy');
        try{
          let comfort;try{comfort=JSON.parse(localStorage.getItem('dsh-chat-comfort.settings.v1')||'null');}catch{}
          const clientPreferences={'dsh-chat-comfort.settings.v1':{enabled:typeof comfort?.enabled==='boolean'?comfort.enabled:true,density:comfort?.density==='compact'?'compact':'comfortable'}};
          const response=await fetch(`${API}/cold-backup`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientPreferences}),cache:'no-store'});
          const payload=await response.json();
          if(payload.cancelled){setMessage('已取消，没有创建备份任务；DSH 继续运行。');setTone('unknown');return;}
          if(!response.ok||!payload.ok){
            setMessage(labels[payload.code||payload.error]||`未启动备份（${payload.code||payload.error||response.status}）。请保持 DSH 运行，检查位置与权限。`);
            setTone('error');return;
          }
          setMessage(`独立助手已接管任务。请保存工作，通过 DSH 菜单或托盘正常退出所有 DSH 实例，再到助手窗口点击“我已正常退出，检查后继续”。`);
          setTone('busy');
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

      const phaseTitle=()=>{
        if(!current)return '本次备份尚未开始';
        if(succeeded)return '备份已完成';
        switch(current.phase){
          case 'waiting':return '等待 DSH 正常退出';
          case 'exit-verified':case 'scanning':case 'checking-dependencies':case 'writing':return '正在备份';
          case 'verifying':return '正在校验';
          case 'failed':return current.error==='BACKUP_ABORTED'?'备份中断':'备份失败';
          default:return current.record==='corrupt'?'备份中断':'等待助手接管';
        }
      };
      const phaseNote=()=>{
        if(!current)return '开始后，进度与结果将在独立备份助手中显示。';
        if(succeeded)return '备份文件夹已生成。';
        switch(current.phase){
          case 'waiting':return '请在独立助手中确认已正常退出 DSH。';
          case 'exit-verified':case 'scanning':case 'checking-dependencies':return '正在检查并读取环境数据。';
          case 'writing':return '正在复制文件到备份文件夹。';
          case 'verifying':return '正在重新计算每个文件的 SHA-256。';
          case 'failed':return current.error==='BACKUP_ABORTED'?'任务在完成前被取消，未生成有效备份文件夹。':'未生成有效备份文件夹；可用备份记录查看诊断。';
          default:return '助手或协调器未留下完整终态，结果未确认。';
        }
      };

      const domains=details?.domains??[];
      const hasDomain=ids=>ids.some(id=>domains.some(d=>d.id===id&&d.files>0));
      const rows=succeeded?[
        ['用户资料与配置',hasDomain(['home/storages','home/memory','home/skills','home/attachments','home/AGENTS.md','home/models','home/dsh-market','home/rewind-snapshots','home/llm-deepseek','home/settings.yaml'])],
        ['Agent 指令及工作区',hasDomain(['workspaces','home/AGENTS.md'])],
        ['Session 历史会话',hasDomain(['home/sessions'])],
        ['插件及安装包',hasDomain(['profile','packages'])],
        ['其他环境数据',hasDomain(['agents','inbox'])||(details?.gaps??[]).length===0],
      ]:[];

      const statusCard=succeeded
        ? h('section',{className:'ep-card'},
            h('div',{className:'ep-row'},icon('check','ep-ok'),
              h('div',{className:'ep-grow'},h('h3',null,'环境备份已完成'),
                h('p',{className:'ep-sub'},details?.complete===false?'备份文件夹已生成，但覆盖检查发现关键缺口；详见 manifest.json。':details?.verified===true?'备份文件夹已生成，完整性校验通过。':'备份文件夹已生成；本次未取得完整性校验记录。'))),
            h('div',{className:'ep-prompt'},h('p',{className:'ep-small'},'备份位置'),
              h('div',{className:'ep-path'},result?.target||'位置未记录')),
            rows.map(([label,ok])=>h('div',{key:label,className:'ep-resultrow'},h('span',null,label),h('span',{className:ok?'ep-ok':'ep-muted'},ok?'已备份':'未包含'))),
            h('div',{className:'ep-resultrow'},h('span',null,'API Key'),h('span',{className:'ep-muted'},'不备份，需重新配置')),
            details&&details.gaps.length>0
              ? h('p',{className:'ep-note'},`另有 ${details.gaps.length} 项覆盖缺口（${details.gaps.slice(0,4).map(g=>g.code).join('、')}），详见备份文件夹中的 manifest.json。`)
              : null,
            h('div',{className:'ep-actions'},
              h('button',{type:'button',className:'ep-primary',onClick:()=>openFolder(current.id)},icon('folder'),'打开备份文件夹'),
              h(CopyButton,{text:commandFor(result?.target||''),label:'复制恢复指令'})),
            h('p',{className:'ep-note'},'在目标 DSH 中提供此备份文件夹的实际路径，发送恢复指令即可。如果已移动文件夹，请将指令中的路径替换为目标电脑上的实际路径。'))
        : h('section',{className:'ep-status','data-tone':current?(current.phase==='failed'?'error':'busy'):'none'},
            h('div',{className:'ep-row'},icon('clock','ep-muted'),
              h('div',{className:'ep-grow'},h('h3',null,phaseTitle()),h('p',{className:'ep-small'},phaseNote()))));

      const profileName=baseName(defaults?.profileDirectory)||'当前 Profile 未确认';
      const backupPage=h('div',null,
        h('div',{className:'ep-card ep-row ep-profile ep-between'},
          h('div',{className:'ep-row ep-grow'},h('span',{className:'ep-icon'},icon('folder')),
            h('div',null,h('strong',null,profileName),h('p',{className:'ep-small'},'当前 Profile'))),
          h('span',{className:'ep-pill'},current?'有任务记录':'本次尚未检查')),
        h('div',{className:'ep-card'},
          h('div',{className:'ep-row ep-between'},
            h('div',{className:'ep-grow'},h('h2',null,'完整环境备份'),
              h('p',{className:'ep-sub'},'将用户资料、会话、Agent 指令、插件及配置保存为可供 Agent 直接读取的环境文件夹。')),
            h('span',{className:'ep-icon ep-big'},icon('folderDown'))),
          h('div',{className:'ep-actions'},
            h('button',{type:'button',className:'ep-primary',disabled:busy,onClick:start},busy?'正在准备…':'创建完整环境备份（离线）'),
            h('span',{className:'ep-small'},'选择备份文件夹保存位置')),
          h('div',{className:'ep-flow'},'选择位置  ›  助手接管  ›  正常退出后备份')),
        h('div',{className:'ep-warn'},icon('warning'),h('div',null,defaults?.privateWarning||'备份不保存已识别的 API Key 配置，但可能包含私人会话、用户资料及插件数据，请妥善保管，不要公开分享。')),
        h(Guide,{}),
        statusCard,
        h('div',{className:'ep-foot'},h('span',null,'已有任务未结束或无法重试？'),
          h('button',{type:'button',className:'ep-link',onClick:()=>setTab('records')},'备份记录 ›')));

      const recordRows=[]; 
      for(const task of [current,...history]){
        if(!task)continue;
        const r=task.result;
        if(!r)continue;
        const label=r.outcome==='success'?'备份完成':r.outcome==='cancelled'?'已取消':r.outcome==='failed'?'备份失败':'结果未确认';
        recordRows.push(h('div',{key:task.id,className:'ep-record'},
          h('div',{className:'ep-row ep-between'},
            h('div',{className:'ep-grow'},h('strong',null,label),
              h('p',{className:'ep-path'},r.target||task.id),
              h('p',null,[r.completedAt?fmtTime(r.completedAt):'',r.bytes?fmtBytes(r.bytes):'',r.files!=null?`${r.files} 个文件`:'',r.sessions!=null?`${r.sessions} 个会话`:''].filter(Boolean).join(' · ')||`任务 ${task.id}`)),
            r.outcome==='success'?h('button',{type:'button',className:'ep-small',onClick:()=>openFolder(task.id)},icon('folder'),'打开'):null),
          r.outcome==='success'?h('p',{className:'ep-small'},r.details?.verified===true?'完整性：逐文件 SHA-256 一致':'完整性：本次未取得校验记录'):null,
          task.error?h('p',{className:'ep-small'},`错误码 ${task.error}`):null));
      }

      const recordsPage=h('div',null,
        h('div',{className:'ep-heading'},h('h3',null,'备份记录'),
          h('button',{type:'button',onClick:()=>load(),disabled:loading},loading?'正在刷新…':'刷新记录')),
        recordRows.length
          ? h('div',null,recordRows)
          : h('div',{className:'ep-card ep-empty'},icon('clock'),h('h3',null,'暂无备份记录'),
              h('p',{className:'ep-sub'},'完成备份后，可在这里查看备份位置及完整性状态。')),
        overview?.state==='lock-present'||overview?.state==='corrupt'
          ? h('div',{className:'ep-card'},h('p',{className:'ep-small'},'检测到未结束或无法确认的任务锁。若独立助手已关闭且没有运行的备份，可检查一次；不能证明安全时不会解锁。'),
              h('div',{className:'ep-actions'},h('button',{type:'button',onClick:checkStale,disabled:busy},'检查异常任务')))
          : null);

      const helpPage=h('div',null,
        h(Guide,{}),
        h('section',{className:'ep-card'},h('h3',null,'重要说明'),
          h('p',null,'工作区工程文件需要另外准备。'),
          h('p',null,'API Key 需要在目标环境重新配置。'),
          h('p',null,'v0.7.7 不兼容旧版 ZIP 环境备份。'),
          h('p',null,'安全恢复：退出 DSH 后使用 node bin/restore.mjs --backup <备份文件夹> --home <DSH_HOME> --app-root <DSH 安装目录>；默认只读预演，确认后加 --apply。'),
          h('p',null,'请妥善保存完整备份文件夹，其中可能包含私人会话与插件数据。')),
        h('section',{className:'ep-card'},h('details',null,h('summary',null,'备份范围与限制'),
          h('div',null,'完整备份覆盖当前 Profile、DSH_HOME 用户数据、已识别的工作区指令与 skills、插件文件与本地安装包。',
            h('p',null,'不包含：API Key 与已识别凭据、工作区工程源码、DSH 安装程序、缓存与日志、其他 Profile。'),
            h('p',null,'完整性校验证明文件字节与生成时一致，不等于恢复后的 DSH 业务运行已验证。')))),
        h('section',{className:'ep-card'},h('details',null,h('summary',null,'当前 Profile 位置'),
          h('div',{className:'ep-path'},defaults?.profileDirectory||'尚未取得当前 Profile。'))));

      const tabs=[['backup','备份'],['records','备份记录'],['help','使用帮助']];
      const onTabKey=(event,index)=>{
        let next;
        if(event.key==='ArrowRight')next=(index+1)%tabs.length;
        else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
        else if(event.key==='Home')next=0;
        else if(event.key==='End')next=tabs.length-1;
        else return;
        event.preventDefault();setTab(tabs[next][0]);event.currentTarget.parentElement.children[next].focus();
      };

      return h('section',{className:'ep','aria-label':'环境备份'},
        h('style',null,css),
        h('header',null,h('h2',null,'环境备份',h('span',{className:'ep-version'},defaults?.version||'0.7.7')),
          h('p',{className:'ep-sub'},'备份当前环境，通过自然语言在新的 DSH 中恢复。')),
        h('div',{className:'ep-tabs',role:'tablist','aria-label':'环境备份功能'},
          tabs.map(([name,label],i)=>h('button',{key:name,id:`ep-tab-${name}`,type:'button',role:'tab','aria-selected':tab===name,
            'aria-controls':`ep-panel-${name}`,tabIndex:tab===name?0:-1,onClick:()=>setTab(name),onKeyDown:event=>onTabKey(event,i)},label))),
        message?h('div',{className:'ep-status','data-tone':tone,role:'status','aria-live':'polite'},h('strong',null,tone==='error'?'需要处理':tone==='ok'?'检查完成':'进行中'),message):null,
        h('div',{key:tab,role:'tabpanel',id:`ep-panel-${tab}`,'aria-labelledby':`ep-tab-${tab}`,tabIndex:0},
          tab==='backup'?backupPage:tab==='records'?recordsPage:helpPage));
    }

    return {inject:['slots'],apply(ctx){ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section',id:'environment-packer',order:60,label:'环境备份'},Section));}};
  }
});
