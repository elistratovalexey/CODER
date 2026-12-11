import { useEffect, useRef, useState } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import { Send, Play, Github, Terminal as TerminalIcon } from 'lucide-react';

function App() {
  const terminalRef = useRef<HTMLDivElement>(null);
  const [chatMessages, setChatMessages] = useState<{role: 'user' | 'assistant', content: string}[]>([
    { role: 'assistant', content: 'Привет! Я Qwen Assistant. Я помогу тебе писать код и управлять терминалом. Попробуй попросить меня написать команду для Ubuntu или Windows.' }
  ]);
  const [input, setInput] = useState('');

  useEffect(() => {
    if (terminalRef.current) {
      const term = new Terminal({ 
        theme: { background: '#1e1e1e', foreground: '#f0f0f0' },
        fontSize: 14,
        fontFamily: 'Monaco, Menlo, "Ubuntu Mono", monospace'
      });
      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(terminalRef.current);
      fitAddon.fit();
      term.write('\x1b[1;32mUniversal Viewer Terminal Ready\x1b[0m\r\n$ ');
      
      window.addEventListener('resize', () => fitAddon.fit());
    }
  }, []);

  const handleSend = () => {
    if (!input.trim()) return;
    const userMsg = input;
    setChatMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setInput('');
    
    // Имитация ответа Qwen (здесь позже будет реальный API вызов)
    setTimeout(() => {
      const response = `Вот команда для выполнения:\n\`\`\`bash\nls -la\n\`\`\`\nНажми ▶, чтобы отправить её в терминал.`;
      setChatMessages(prev => [...prev, { role: 'assistant', content: response }]);
    }, 800);
  };

  return (
    <div className="flex h-screen w-screen bg-gray-900 text-white overflow-hidden font-sans">
      {/* ЛЕВАЯ ПАНЕЛЬ: Чат (50%) */}
      <div className="w-1/2 flex flex-col border-r border-gray-700">
        <div className="p-3 bg-gray-800 font-bold border-b border-gray-700 flex items-center gap-2">
          <span className="text-blue-400">🤖</span> Qwen AI Assistant
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {chatMessages.map((msg, idx) => (
            <div key={idx} className={`p-3 rounded-lg ${msg.role === 'user' ? 'bg-blue-600 ml-8' : 'bg-gray-700 mr-8'}`}>
              <div className="whitespace-pre-wrap font-mono text-sm">{msg.content}</div>
              {msg.role === 'assistant' && msg.content.includes('```bash') && (
                <button className="mt-2 flex items-center gap-1 bg-green-600 hover:bg-green-700 text-xs px-2 py-1 rounded transition">
                  <Play size={12} /> В терминал
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-gray-700 flex gap-2">
          <input 
            className="flex-1 bg-gray-800 border border-gray-600 rounded p-2 text-white focus:outline-none focus:border-blue-500"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Спросите Qwen или попросите написать код..."
          />
          <button onClick={handleSend} className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded flex items-center gap-2">
            <Send size={16} />
          </button>
        </div>
      </div>

      {/* ПРАВАЯ ЧАСТЬ (50%) */}
      <div className="w-1/2 flex flex-col">
        {/* ПРАВАЯ ВЕРХНЯЯ: Терминал (50%) */}
        <div className="h-1/2 flex flex-col border-b border-gray-700">
          <div className="p-2 bg-gray-800 font-bold border-b border-gray-700 flex justify-between items-center">
            <span className="flex items-center gap-2"><TerminalIcon size={16}/> Terminal</span>
            <span className="text-xs text-gray-400">Ubuntu / Windows</span>
          </div>
          <div ref={terminalRef} className="flex-1 bg-[#1e1e1e] p-2" />
        </div>

        {/* ПРАВАЯ НИЖНЯЯ: GitHub Status (50%) */}
        <div className="h-1/2 flex flex-col">
          <div className="p-2 bg-gray-800 font-bold border-b border-gray-700 flex justify-between items-center">
            <span className="flex items-center gap-2"><Github size={16}/> GitHub Actions</span>
            <span className="text-xs text-green-400 flex items-center gap-1">● Build: Success</span>
          </div>
          <div className="flex-1 p-4 bg-gray-900 overflow-y-auto">
            <div className="space-y-2">
              <div className="flex justify-between items-center p-2 bg-gray-800 rounded border-l-4 border-green-500">
                <span className="text-sm">main: chore: init universal viewer</span>
                <span className="text-xs text-gray-400">2 мин назад</span>
              </div>
              <p className="text-sm text-gray-400 mt-4">Здесь будет отображаться реальный статус сборок через GitHub API.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
