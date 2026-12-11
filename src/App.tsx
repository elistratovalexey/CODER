import { useEffect, useRef, useState } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { Command } from '@tauri-apps/plugin-shell';
import 'xterm/css/xterm.css';
import { Send, Play, Github, Terminal as TerminalIcon, RefreshCw } from 'lucide-react';

function App() {
  const termRef = useRef<HTMLDivElement>(null);
  const termInstance = useRef<Terminal | null>(null);
  const [chatMessages, setChatMessages] = useState<{role: 'user'|'assistant', content: string}[]>([
    { role: 'assistant', content: 'Привет! Я UniversalCoder AI. Напиши команду или попроси код — кнопка ▶ отправит её в терминал.' }
  ]);
  const [input, setInput] = useState('');
  const [currentVersion] = useState('0.1.0');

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
  }, []);

  const runInTerminal = async (cmd: string) => {
    const term = termInstance.current;
    if (!term) return;
    term.write(`\x1b[1;33m$ ${cmd}\x1b[0m\r\n`);
    
    try {
      const isWin = navigator.platform.toLowerCase().includes('win');
      const shell = isWin ? 'cmd' : 'bash';
      const args = isWin ? ['/c', cmd] : ['-lc', cmd];
      
      const command = Command.create(shell, args);
      
      // stdout/stderr — это свойства-эмиттеры, НЕ события в .on()
      command.stdout.on('data', (line: string) => {
        term.writeln(line);
      });
      command.stderr.on('data', (line: string) => {
        term.writeln(`\x1b[31m${line}\x1b[0m`);
      });
      
      // close и error — вот эти события существуют в .on()
      command.on('close', (data: { code: number | null; signal: number | null }) => {
        term.write(`\x1b[2m[exit ${data.code}]\x1b[0m\r\n$ `);
      });
      command.on('error', (error: string) => {
        term.writeln(`\x1b[31mProcess error: ${error}\x1b[0m`);
      });
      
      await command.spawn();
      // Завершение обрабатывается через событие 'close' выше
    } catch (e: any) {
      term.writeln(`\x1b[31mError: ${e.message || e}\x1b[0m`);
    }
  };

  const extractCommands = (text: string): string[] => {
    const matches = [...text.matchAll(/```(?:bash|sh|shell|powershell|cmd)?\n([\s\S]*?)```/g)];
    return matches.map(m => m[1].trim()).filter(Boolean);
  };

  const handleSend = () => {
    if (!input.trim()) return;
    setChatMessages(prev => [...prev, { role: 'user', content: input }]);
    const q = input;
    setInput('');
    setTimeout(() => {
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: `Выполню для запроса «${q}»:\n\`\`\`bash\n${q}\n\`\`\``
      }]);
    }, 400);
  };

  return (
    <div className="flex h-screen w-screen bg-gray-900 text-white overflow-hidden">
      <div className="w-1/2 flex flex-col border-r border-gray-700">
        <div className="p-3 bg-gray-800 font-bold border-b border-gray-700 flex justify-between items-center">
          <span>🤖 UniversalCoder AI</span>
          <button className="flex items-center gap-2 px-3 py-1 rounded text-xs bg-blue-600 hover:bg-blue-700">
            <RefreshCw size={16}/>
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
