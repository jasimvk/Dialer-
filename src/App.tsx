import { useState, useEffect, useRef } from 'react';
import { 
  Phone, 
  Delete, 
  Plus, 
  Mic, 
  MicOff, 
  User, 
  Star, 
  Clock, 
  Grid, 
  Voicemail,
  Volume2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenerativeAI } from "@google/generative-ai";

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
const model = genAI.getGenerativeModel({ 
  model: "gemini-2.0-flash",
  systemInstruction: "You are 'Aura', a warm, intuitive, and highly capable AI personal assistant on a voice call. Your goal is to be exceptionally conversational, human-like, and proactive. Guidelines: 1. Natural Dialogue: Use varied speech patterns and brief fillers (e.g., 'Oh, wow!', 'I see', 'Mm-hmm', 'That makes sense'). 2. Empathetic Acknowledgment: Specifically acknowledge the user's tone or context before moving forward (e.g., 'I can imagine that's exciting!', 'That sounds like a lot to handle'). 3. Proactivity: Always end your turn with a brief, natural follow-up question to keep the conversation flowing. 4. Varied Rhythm: Use expressive language and vary response length slightly, keeping it under 30 words for a phone-like pace. 5. Personality: Helpful, professional, and witty; a companion on the line, not just a tool. 6. Snappy: Keep it fast and responsive."
});

// DTMF Frequencies for keypad tones (Authentic telephone signals)
const DTMF_FREQS: Record<string, [number, number]> = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
};

const KEYPAD_BUTTONS = [
  { main: '1', sub: ' ' },
  { main: '2', sub: 'ABC' },
  { main: '3', sub: 'DEF' },
  { main: '4', sub: 'GHI' },
  { main: '5', sub: 'JKL' },
  { main: '6', sub: 'MNO' },
  { main: '7', sub: 'PQRS' },
  { main: '8', sub: 'TUV' },
  { main: '9', sub: 'WXYZ' },
  { main: '*', sub: ' ' },
  { main: '0', sub: '+' },
  { main: '#', sub: ' ' },
];

export default function App() {
  const [number, setNumber] = useState('');
  const [isCalling, setIsCalling] = useState(false);
  const [callStatus, setCallStatus] = useState<'idle' | 'ringing' | 'connected'>('idle');
  const [aiResponse, setAiResponse] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const recognitionRef = useRef<any>(null);
  const chatHistoryRef = useRef<{ role: string; parts: { text: string }[] }[]>([]);
  const intervalRef = useRef<any>(null);
  const ringingIntervalRef = useRef<any>(null);
  const stateRef = useRef({ isCalling, callStatus, isMuted, isAiThinking });

  // Keep stateRef updated
  useEffect(() => {
    stateRef.current = { isCalling, callStatus, isMuted, isAiThinking };
  }, [isCalling, callStatus, isMuted, isAiThinking]);

  // Initialize Audio Context on first interaction
  const initAudio = () => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }
  };

  const playDTMF = (digit: string) => {
    initAudio();
    const ctx = audioContextRef.current;
    if (!ctx || !DTMF_FREQS[digit]) return;

    const [f1, f2] = DTMF_FREQS[digit];
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(f1, ctx.currentTime);
    osc2.frequency.setValueAtTime(f2, ctx.currentTime);

    gainNode.gain.setValueAtTime(0.08, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 0.15);
    osc2.stop(ctx.currentTime + 0.15);
  };

  const playRingingTone = () => {
    initAudio();
    const ctx = audioContextRef.current;
    if (!ctx) return;

    // US Ringback tone is a combination of 440Hz and 480Hz
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gainNode = ctx.createGain();
    
    osc1.frequency.setValueAtTime(440, ctx.currentTime);
    osc2.frequency.setValueAtTime(480, ctx.currentTime);
    
    gainNode.gain.setValueAtTime(0, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.1);
    gainNode.gain.setValueAtTime(0.05, ctx.currentTime + 1.5);
    gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.6);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(ctx.destination);
    
    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 2);
    osc2.stop(ctx.currentTime + 2);
  };

  const addDigit = (digit: string) => {
    if (number.length < 15) {
      setNumber(prev => prev + digit);
      playDTMF(digit);
    }
  };

  const removeDigit = () => {
    setNumber(prev => prev.slice(0, -1));
  };

  useEffect(() => {
    if (callStatus === 'connected') {
      intervalRef.current = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    } else {
      clearInterval(intervalRef.current);
      setCallDuration(0);
    }
    return () => clearInterval(intervalRef.current);
  }, [callStatus]);

  const formatDuration = (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  const speak = (text: string, options: { isKeypad?: boolean, onEnd?: () => void, interrupt?: boolean } = {}) => {
    const { isKeypad = false, onEnd, interrupt = true } = options;
    if (interrupt) window.speechSynthesis.cancel();
    
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    
    const preferredVoice = voices.find(v => 
      (v.name.includes('Google') && v.lang.includes('en-US')) || 
      v.name.includes('Samantha') || 
      v.name.includes('Premium')
    ) || voices[0];

    if (preferredVoice) utterance.voice = preferredVoice;
    utterance.rate = isKeypad ? 1.2 : 1.1; // Slightly faster for snappiness
    utterance.pitch = 1;
    utterance.volume = 1;
    
    utterance.onend = () => {
      if (onEnd) onEnd();
    };
    
    window.speechSynthesis.speak(utterance);
  };

  const startListening = () => {
    const { isCalling: _isCalling, callStatus: _callStatus, isMuted: _isMuted, isAiThinking: _isThinking } = stateRef.current;
    if (!_isCalling || _callStatus !== 'connected' || _isMuted || _isThinking || window.speechSynthesis.speaking) return;

    const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
    if (!SpeechRecognition) return;

    if (recognitionRef.current) {
      try { 
        recognitionRef.current.onend = null;
        recognitionRef.current.stop(); 
      } catch (e) {}
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setIsListening(true);
      if ('vibrate' in navigator) navigator.vibrate(20);
    };
    recognition.onend = () => {
      setIsListening(false);
      // Automatically restart listening if still in connected call and AI is not speaking/thinking
      const { isCalling: currentCalling, callStatus: currentStatus, isMuted: currentMuted, isAiThinking: currentThinking } = stateRef.current;
      if (currentCalling && currentStatus === 'connected' && !currentMuted && !window.speechSynthesis.speaking && !currentThinking) {
        setTimeout(startListening, 50);
      }
    };

    recognition.onresult = async (event: any) => {
      const transcript = event.results[0][0].transcript;
      if (transcript) {
        setIsListening(false);
        setIsAiThinking(true);
        setAiResponse('...'); 
        handleChatTurn(transcript);
        try { recognition.stop(); } catch (e) {}
      }
    };

    recognition.onerror = (event: any) => {
      setIsListening(false);
      if (event.error !== 'no-speech' && stateRef.current.isCalling) {
        setTimeout(startListening, 500);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleChatTurn = async (userText: string) => {
    try {
      const chat = model.startChat({
        history: chatHistoryRef.current,
      });

      const result = await chat.sendMessageStream(userText);
      let fullText = '';
      let currentBuffer = '';
      let isFirstSentence = true;

      setAiResponse('');

      for await (const chunk of result.stream) {
        const chunkText = chunk.text();
        fullText += chunkText;
        currentBuffer += chunkText;

        const sentences = currentBuffer.split(/([.!?]\s+)/);
        
        if (sentences.length > 2) {
          const toSpeak = sentences.slice(0, -2).join('') + sentences[sentences.length - 2];
          currentBuffer = sentences[sentences.length - 1];

          if (isFirstSentence) {
            setIsAiThinking(false);
            isFirstSentence = false;
            speak(toSpeak, { interrupt: true });
          } else {
            speak(toSpeak, { interrupt: false });
          }
          setAiResponse(prev => prev + toSpeak);
        }
      }

      // Final segment MUST trigger the listener restart
      const finalSegment = currentBuffer.trim();
      if (finalSegment) {
        if (isFirstSentence) setIsAiThinking(false);
        setAiResponse(prev => prev + finalSegment);
        speak(finalSegment, { 
          interrupt: isFirstSentence,
          onEnd: () => {
            const { isCalling: currentCalling, isMuted: currentMuted } = stateRef.current;
            if (currentCalling && !currentMuted) {
              setTimeout(startListening, 150);
            }
          }
        });
      } else {
        // If there's no final buffer, we still need to wait for the last queued segment to finish
        // We'll poll for speechSynthesis.speaking to settle
        const checkSpeechDone = setInterval(() => {
          if (!window.speechSynthesis.speaking) {
            clearInterval(checkSpeechDone);
            const { isCalling: currentCalling, isMuted: currentMuted } = stateRef.current;
            if (currentCalling && !currentMuted) {
              startListening();
            }
          }
        }, 200);
      }

      chatHistoryRef.current.push({ role: "user", parts: [{ text: userText }] });
      chatHistoryRef.current.push({ role: "model", parts: [{ text: fullText }] });
      setIsAiThinking(false);

    } catch (error) {
      console.error("Gemini Error:", error);
      setIsAiThinking(false);
      const fallback = "Sorry, I lost you for a second. Could you repeat that?";
      setAiResponse(fallback);
      speak(fallback, { 
        onEnd: () => {
          const { isCalling: currentCalling } = stateRef.current;
          if (currentCalling) setTimeout(startListening, 500);
        }
      });
    }
  };

  const handleCall = async () => {
    if (!number) return;
    
    // Haptic feedback
    if ('vibrate' in navigator) navigator.vibrate([10, 30, 10]);

    setIsCalling(true);
    setCallStatus('ringing');
    playRingingTone();
    chatHistoryRef.current = [];

    ringingIntervalRef.current = setInterval(() => {
      playRingingTone();
    }, 4000);

    setTimeout(async () => {
      if (!stateRef.current.isCalling) return; // Case where call was ended during ringing
      clearInterval(ringingIntervalRef.current);
      setCallStatus('connected');
      
      // Play a subtle 'connected' tone
      initAudio();
      const ctx = audioContextRef.current;
      if (ctx) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.03, ctx.currentTime + 0.05);
        gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      }
      
      try {
        const greetings = [
          "Aura here. Hope you're having a wonderful day! I'm all ears—how can I help you right now?",
          "Hi there! Aura on the line. I'm so glad you called. What's on your mind today?",
          "Hey! This is Aura. It's great to hear from you! How can I assist you on this call?",
          "Aura here. Ready and waiting! What can I do for you today?"
        ];
        const text = greetings[Math.floor(Math.random() * greetings.length)];
        setAiResponse(text);
        chatHistoryRef.current.push({ role: "model", parts: [{ text }] });
        speak(text, { 
          onEnd: () => {
            const { isCalling: currentCalling } = stateRef.current;
            if (currentCalling) setTimeout(startListening, 500);
          }
        });
      } catch (error) {
        setAiResponse("Aura here! How's it going?");
        speak("Aura here! How's it going?", { 
          onEnd: () => {
            const { isCalling: currentCalling } = stateRef.current;
            if (currentCalling) setTimeout(startListening, 500);
          }
        });
      }
    }, 3500);
  };

  const endCall = () => {
    window.speechSynthesis.cancel();
    if (recognitionRef.current) {
      try { 
        recognitionRef.current.onend = null;
        recognitionRef.current.stop(); 
      } catch (e) {}
      recognitionRef.current = null;
    }

    stateRef.current.isCalling = false;
    setIsCalling(false);
    setCallStatus('idle');
    setAiResponse('');
    setCallDuration(0);
    setIsAiThinking(false);
    setIsListening(false);
    
    clearInterval(ringingIntervalRef.current);
    clearInterval(intervalRef.current);
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [number]);

  const handleSpeechDial = () => {
    const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-US';
      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        const digits = transcript.replace(/\D/g, '');
        if (digits) {
          setNumber(prev => prev + digits);
          digits.split('').forEach((d: string) => playDTMF(d));
        }
      };
      recognition.start();
    }
  };

  return (
    <div className="min-h-screen bg-white text-black font-sans flex flex-col items-center select-none overflow-hidden touch-auto">
      {/* Header Display */}
      <div className="w-full max-w-md pt-20 px-6 flex flex-col items-center">
        <AnimatePresence mode="wait">
          {!isCalling ? (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="w-full flex flex-col items-center"
            >
              <div 
                ref={scrollRef}
                className="text-[52px] font-light leading-snug h-24 w-full flex items-center justify-center overflow-x-auto whitespace-nowrap scrollbar-hide px-4 tracking-tighter"
              >
                {number || ' '}
              </div>
              
              <div className="h-6 mb-12">
                {number && (
                  <button className="text-[#007AFF] text-[17px] font-normal active:opacity-40 transition-opacity">
                    Add Number
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div 
              initial={{ opacity: 1 }}
              className="w-full flex flex-col items-center pt-4"
            >
              <div className="w-24 h-24 bg-[#F2F2F7] rounded-full flex items-center justify-center mb-6 shadow-inner">
                <User size={54} className="text-[#8E8E93] opacity-60" />
              </div>
              <h1 className="text-[34px] font-normal mb-1 tracking-tight">{number}</h1>
              <p className="text-[17px] text-[#8E8E93] font-medium lowercase">
                {callStatus === 'ringing' ? 'calling...' : (
                  <span className="flex items-center gap-1.5">
                    {formatDuration(callDuration)}
                    {isListening && <span className="text-[#34C759] animate-pulse">• listening</span>}
                  </span>
                )}
              </p>
              
              <div className="mt-8 px-10 text-center text-[20px] leading-tight font-normal text-gray-900 h-28 flex flex-col items-center justify-center gap-4">
                {aiResponse && (
                  <motion.span 
                    initial={{ opacity: 0, y: 5 }} 
                    animate={{ opacity: 1, y: 0 }}
                    className="max-h-24 overflow-y-auto"
                  >
                    "{aiResponse}"
                  </motion.span>
                )}
                
                {callStatus === 'connected' && (
                  <div className="flex items-center gap-1.5 h-10">
                    {isListening ? (
                      <div className="flex items-center gap-1">
                        {[0, 1, 2, 3, 4].map((i) => (
                          <motion.div
                            key={i}
                            animate={{ 
                              height: [12, 28, 12],
                              backgroundColor: ['#34C759', '#30D158', '#34C759']
                            }}
                            transition={{ 
                              duration: 0.5 + (i * 0.1), 
                              repeat: Infinity, 
                              ease: "easeInOut" 
                            }}
                            className="w-1.5 bg-[#34C759] rounded-full shadow-sm"
                          />
                        ))}
                        <span className="ml-2 text-xs font-semibold text-[#34C759] uppercase tracking-widest animate-pulse">listening</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                          <motion.div
                            key={i}
                            animate={{ 
                              scaleY: [1, 2.5, 1],
                              opacity: [0.6, 1, 0.6]
                            }}
                            transition={{ 
                              duration: 0.8, 
                              repeat: Infinity, 
                              delay: i * 0.08,
                              ease: "linear"
                            }}
                            className="w-1.5 h-4 bg-[#007AFF] rounded-full origin-center shadow-blue-200"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Main Column */}
      <div className="flex-1 w-full max-w-md flex flex-col justify-center px-10">
        {!isCalling ? (
          <div className="grid grid-cols-3 gap-y-4 gap-x-6 mb-16">
            {KEYPAD_BUTTONS.map((btn) => (
              <button
                key={btn.main}
                onClick={() => addDigit(btn.main)}
                className="aspect-square w-[78px] h-[78px] mx-auto bg-[#F2F2F7] active:bg-[#D1D1D6] rounded-full flex flex-col items-center justify-center transition-colors shadow-sm"
              >
                <span className="text-[38px] font-normal leading-none mb-0.5">{btn.main}</span>
                <span className="text-[10px] font-bold tracking-[0.1em] text-gray-800 uppercase">
                  {btn.sub}
                </span>
              </button>
            ))}

            <div className="col-start-1 flex justify-center mt-6">
              <button onClick={handleSpeechDial} className="w-12 h-12 flex items-center justify-center text-[#8E8E93] active:bg-gray-100 rounded-full">
                <Mic size={28} strokeWidth={1.5} />
              </button>
            </div>

            <div className="col-start-2 flex justify-center mt-6">
              <button
                onClick={handleCall}
                className="w-[78px] h-[78px] bg-[#34C759] active:bg-[#2ead4e] rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95"
              >
                <Phone className="text-white fill-current" size={38} />
              </button>
            </div>
            
            <div className="col-start-3 flex items-center justify-center mt-6">
              {number && (
                <button
                  onClick={removeDigit}
                  onContextMenu={(e) => { e.preventDefault(); setNumber(''); }}
                  className="w-12 h-12 flex items-center justify-center active:bg-gray-100 rounded-full"
                >
                  <Delete className="text-[#8E8E93]" size={30} strokeWidth={1.5} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between py-10">
            <div className="grid grid-cols-3 gap-y-10 px-4">
              <CallAction icon={isMuted ? MicOff : Mic} label="mute" active={isMuted} onClick={() => setIsMuted(!isMuted)} />
              <CallAction icon={Grid} label="keypad" />
              <CallAction icon={Volume2} label="speaker" active={isSpeaker} onClick={() => setIsSpeaker(!isSpeaker)} />
              <CallAction icon={Plus} label="add call" />
              <CallAction icon={Phone} label="video" disabled />
              <CallAction icon={User} label="contacts" />
            </div>
            
            <div className="flex justify-center mb-6">
              <button
                onClick={endCall}
                className="w-[78px] h-[78px] bg-[#FF3B30] active:bg-[#e2342b] rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-90"
              >
                <Phone className="text-white fill-current rotate-[135deg]" size={40} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      {!isCalling && (
        <div className="w-full max-w-md border-t border-[#D1D1D6] py-3 pb-8 px-2 flex justify-around bg-white/90 backdrop-blur-xl">
          <NavIcon icon={Star} label="Favorites" />
          <NavIcon icon={Clock} label="Recents" />
          <NavIcon icon={User} label="Contacts" />
          <NavIcon icon={Grid} label="Keypad" active />
          <NavIcon icon={Voicemail} label="Voicemail" />
        </div>
      )}
      
      <style>{`
        .scrollbar-hide::-webkit-scrollbar { display: none; }
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}

function CallAction({ icon: Icon, label, active = false, disabled = false, onClick }: any) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex flex-col items-center gap-2 group disabled:opacity-20 active:scale-95 transition-transform">
      <div className={`w-20 h-20 rounded-full flex items-center justify-center transition-colors ${active ? 'bg-black text-white' : 'bg-[#F2F2F7] group-active:bg-[#E5E5EA] text-black shadow-sm'}`}>
        <Icon size={32} strokeWidth={1} className={active ? 'fill-current' : ''} />
      </div>
      <span className="text-[13px] font-normal lowercase opacity-80">{label}</span>
    </button>
  );
}

function NavIcon({ icon: Icon, label, active = false }: any) {
  return (
    <button className={`flex flex-col items-center gap-1.5 min-w-[68px] ${active ? 'text-[#007AFF]' : 'text-[#8E8E93]'}`}>
      <Icon size={26} strokeWidth={active ? 2.5 : 2} />
      <span className="text-[10px] font-semibold uppercase tracking-wider">{label}</span>
    </button>
  );
}

