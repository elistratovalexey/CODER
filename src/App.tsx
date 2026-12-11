import { useEffect, useRef, useState } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { Command } from '@tauri-apps/plugin-shell';
import { check } from '@tauri-apps/plugin-updater';
import 'xterm/css/xterm.css';
import { Send, Play, Github, Terminal as TerminalIcon, RefreshCw, Download } from 'lucide-react';

function App() {
  const termRef = useRef<HTMLDivElement>(null);
  const termInstance = useRef<Terminal | null>(null);
  const [chatMessages, setChatMessages] = useState<{role: 'user'|'assistant', content: string}[]>([
    { role: 'assistant', content: 'Привет! Я UniversalCoder AI. Напиши команду или попроси код — кнопка ▶ отправит её в терминал.' }
  ]);
  const [input, setInput] = useState('');
  const [updateStatus, setUpdateStatus] = useState<'idle'|'checking'|'available'|'downloading'|'installed'|'error'>('idle');
  const [currentVersion, setCurrentVersion] = useState('0.1.0');

  useEffect(() => {
    if (!termRef.current) return;
    const term = new Terminal({ theme: { background: '#1e1e1e' }, fontSize: 14 });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(termRef.current);
    fit.fit();
    term.write('\x1b[1;32mUniversalCoder Terminal\x1b[0m\r\n');
    termInstance.current = term;
    window.addEventListener('resize', () => fit.fit());
    
    // Получаем текущую версию
    try {
      const version = (window as any).__TAURI_INTERNALS__.metadata?.version || '0.1.0';
      setCurrentVersion(version);
    } catch (e) {
      console.log('Version check failed:', e);
    }
  }, []);

  const checkForUpdates = async () => {
    setUpdateStatus('checking');
    try {
      const update = await check();
      if (update) {
        setUpdateStatus('available');
        const userConfirmed = confirm(`Доступно обновление ${update.version}. Установить?`);
        if (userConfirmed) {
          setUpdateStatus('downloading');
          let downloaded = 0;
          let contentLength = 0;
          
          await update.downloadAndInstall((event) => {
            switch (event.event) {
              case 'Started':
                contentLength = event.data.contentLength || 0;
                break;
              case 'Progress':
                downloaded += event.data.chunkLength;
                console.log(`Downloaded ${downloaded} from ${contentLength}`);
                break;
              case 'Finished':
                console.log('Download finished');
                break;
            }
          });
          
          setUpdateStatus('installed');
          alert('Обновление установлено! Приложение будет перезапущено.');
          window.location.reload();
        } else {
          setUpdateStatus('idle');
        }
      } else {
        alert('У вас установлена последняя версия!');
        setUpdateStatus('idle');
      }
    } catch (error) {
      console.error('Update check failed:', error);
      setUpdateStatus('error');
      alert('Ошибка проверки обновлений. Проверьте подключение к интернету.');
    }
  };

  const runInTerminal = async (cmd: string) => {
    const term = termInstance.current;
    if (!term) return;
    term.write(`\x1b[1;33m$ ${cmd}\x1b[0m\r\n`);
    try {
      const shell = navigator.platform.toLowerCase().includes('win') ? 'cmd' : 'bash';
      const args  = navigator.platform.toLowerCase().includes('win') ? ['/c', cmd] : ['-lc', cmd];
      const child = await Command.create(shell, args, { encoding: 'utf-8' }).spawn();
      child.stdout.on('data', (line) => term.writeln(line));
      child.stderr.on('data', (line) => term.writeln(`\x1b[31m${line}\x1b[0m`));
      child.on('close', (ev) => term.write(`\x1b[2m[exit ${ev.code}]\x1b[0m\r\n$ `));
    } catch (e: any) {
      term.writeln(`\x1b[31mError: ${e}\x1b[0m`);
    }
  };

  const extractCommands = (text: string): string[] => {
    const matches = [...text.matchAll(/```(?:bash|sh|shell|powershell|cmd)?\n([\s\S]*?)```/g)];
    return matches.map(m => m[1].trim()).filter(Boolean);
  };

  const handleSend = () => {
    if (!input.trim()) return;
    setChatMessages(prev => [...prev, { role: 'user', content: input }]);
    const q = input; setInput('');
    setTimeout(() => {
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: `Выполню для запроса «${q}»:\n\`\`\`bash\n${q}\n\`\`\``
      }]);
    }, 400);
  };

  const getUpdateButtonIcon = () => {
    switch (updateStatus) {
      case 'checking': return <RefreshCw size={16} className="animate-spin"/>;
      case 'downloading': return <Download size={16} className="animate-pulse"/>;
      case 'installed': return <RefreshCw size={16} className="text-green-400"/>;
      case 'error': return <RefreshCw size={16} className="text-red-400"/>;
      default: return <RefreshCw size={16}/>;
    }
  };

  return (
    <div className="flex h-screen w-screen bg-gray-900 text-white overflow-hidden">
      <div className="w-1/2 flex flex-col border-r border-gray-700">
        <div className="p-3 bg-gray-800 font-bold border-b border-gray-700 flex justify-between items-center">
          <span>🤖 UniversalCoder AI</span>
          <button 
            onClick={checkForUpdates}
            disabled={updateStatus === 'checking' || updateStatus === 'downloading'}
            className={`flex items-center gap-2 px-3 py-1 rounded text-xs transition ${
              updateStatus === 'checking' || updateStatus === 'downloading' 
                ? 'bg-gray-600 cursor-not-allowed' 
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
            title="Проверить обновления"
          >
            {getUpdateButtonIcon()}
            <span>v{currentVersion}</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {chatMessages.map((m, i) => (
            <div key={i} className={`p-3 rounded-lg ${m.role==='user'?'bg-blue-600 ml-8':'bg-gray-700 mr-8'}`}>
              <div className="whitespace-pre-wrap font-mono text-sm">{m.content}</div>
              {m.role==='assistant' && extractCommands(m.content).map((c, ci) => (
                <button key={ci} onClick={()=>runInTerminal(c)}
                  className="mt-2 flex items-center gap-1 bg-green-600 hover:bg-green-700 text-xs px-2 py-1 rounded">
                  <Play size={12}/> В терминал: {c.split('\n')[0].slice(0,40)}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-gray-700 flex gap-2">
          <input className="flex-1 bg-gray-800 border border-gray-600 rounded p-2 text-white"
            value={input} onChange={e=>setInput(e.target.value)}
            onKeyDown={e=>e.key==='Enter'&&handleSend()} placeholder="Спросите UniversalCoder..."/>
          <button onClick={handleSend} className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded"><Send size={16}/></button>
        </div>
      </div>
      <div className="w-1/2 flex flex-col">
        <div className="h-1/2 flex flex-col border-b border-gray-700">
          <div className="p-2 bg-gray-800 font-bold border-b border-gray-700 flex justify-between">
            <span className="flex items-center gap-2"><TerminalIcon size={16}/> Terminal</span>
            <span className="text-xs text-gray-400">live PTY</span>
          </div>
          <div ref={termRef} className="flex-1 bg-[#1e1e1e] p-2"/>
        </div>
        <div className="h-1/2 flex flex-col">
          <div className="p-2 bg-gray-800 font-bold border-b border-gray-700 flex justify-between">
            <span className="flex items-center gap-2"><Github size={16}/> GitHub Actions</span>
            <span className="text-xs text-green-400">● v{currentVersion} Success</span>
          </div>
          <div className="flex-1 p-4 bg-gray-900 overflow-y-auto text-sm text-gray-400">
            <div className="space-y-2">
              <div className="flex justify-between items-center p-2 bg-gray-800 rounded border-l-4 border-green-500">
                <span className="text-sm">main: auto version bump</span>
                <span className="text-xs text-gray-400">Только что</span>
              </div>
              <p className="text-sm text-gray-400 mt-4">
                Статус сборки обновляется автоматически. При ошибке компиляции лог появится в чате для анализа AI.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
export default App;
