import { useEffect, useState } from "react";
import {
  CalendarDays, Check, CheckCircle2, CircleUserRound, ListTodo,
  MessageCircle, Plus, ShoppingBasket, Sparkles, Wallet,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

type Task = { id: string; title: string; due_at: string | null; completed: boolean };
type ShoppingItem = { id: string; name: string; purchased: boolean };

export default function App() {
  const [sessionReady, setSessionReady] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [shopping, setShopping] = useState<ShoppingItem[]>([]);
  const [taskText, setTaskText] = useState("");
  const [shoppingText, setShoppingText] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [googleConnected, setGoogleConnected] = useState(false);
  const [whatsPhone, setWhatsPhone] = useState("");

  useEffect(() => {
    if (!supabase) { setSessionReady(true); return; }
    supabase.auth.getSession().then(({ data }) => {
      setUserEmail(data.session?.user.email ?? null);
      setSessionReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !userEmail) return;
    let active = true;
    Promise.all([
      supabase.from("tasks").select("id,title,due_at,completed").order("created_at", { ascending: false }).limit(20),
      supabase.from("shopping_items").select("id,name,purchased").order("created_at", { ascending: false }).limit(20),
    ]).then(([taskResult, shoppingResult]) => {
      if (!active) return;
      if (taskResult.error) setNotice(taskResult.error.message);
      else setTasks((taskResult.data ?? []) as Task[]);
      if (shoppingResult.error) setNotice(shoppingResult.error.message);
      else setShopping((shoppingResult.data ?? []) as ShoppingItem[]);
    });
    return () => { active = false; };
  }, [userEmail]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
    setNotice(error ? error.message : "Login realizado.");
  }
  async function signUp(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    const { error } = await supabase.auth.signUp({ email: authEmail, password: authPassword });
    setNotice(error ? error.message : "Cadastro enviado. Confira seu e-mail para confirmar a conta.");
  }
  useEffect(() => {
    if (!supabase || !userEmail) return;
    supabase.functions.invoke("google-calendar", { body: { action: "status" } }).then(({ data }) => setGoogleConnected(Boolean(data?.connected)));
    supabase.from("profiles").select("phone").single().then(({ data }) => setWhatsPhone(data?.phone ?? ""));
  }, [userEmail]);

  async function connectGoogle() {
    if (!supabase) return;
    const { data, error } = await supabase.functions.invoke("google-calendar", { body: { action: "connect_url" } });
    if (error || !data?.url) { setNotice(data?.error || error?.message || "Não foi possível iniciar a conexão Google."); return; }
    window.location.assign(data.url);
  }
  async function saveWhatsPhone() {
    if (!supabase) return;
    const normalized = whatsPhone.replace(/\\D/g, "");
    if (normalized && !/^55\\d{10,13}$/.test(normalized)) { setNotice("Use o formato internacional: 55 + DDD + número."); return; }
    const { error } = await supabase.from("profiles").update({ phone: normalized || null });
    setNotice(error ? error.message : "Número do WhatsApp salvo.");
  }
  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !taskText.trim()) return;
    const { data, error } = await supabase.from("tasks").insert({ title: taskText.trim() }).select("id,title,due_at,completed").single();
    if (error) setNotice(error.message);
    else { setTasks((current) => [data as Task, ...current]); setTaskText(""); }
  }
  async function toggleTask(task: Task) {
    if (!supabase) return;
    const { error } = await supabase.from("tasks").update({ completed: !task.completed }).eq("id", task.id);
    if (error) setNotice(error.message);
    else setTasks((current) => current.map((item) => item.id === task.id ? { ...item, completed: !item.completed } : item));
  }
  async function addShoppingItem(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !shoppingText.trim()) return;
    const { data, error } = await supabase.from("shopping_items").insert({ name: shoppingText.trim() }).select("id,name,purchased").single();
    if (error) setNotice(error.message);
    else { setShopping((current) => [data as ShoppingItem, ...current]); setShoppingText(""); }
  }

  if (!sessionReady) return <main className="loading">Preparando sua KARINE...</main>;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-mark"><Sparkles size={20} /></span><span>KARINE</span></a>
        <div className="top-actions">
          <span className="status"><span /> Assistente pessoal</span>
          {userEmail && <button className="avatar" title="Sair" onClick={() => supabase?.auth.signOut()}><CircleUserRound /></button>}
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">SUA ROTINA, MAIS INTELIGENTE</p>
          <h1>Bom ter você<br /><em>por aqui.</em></h1>
          <p className="hero-sub">Organize tarefas, compromissos e compras em um só lugar. A KARINE ajuda você a manter tudo em ordem.</p>
          <div className="hero-tags"><span><MessageCircle size={15}/> WhatsApp</span><span><CalendarDays size={15}/> Google Agenda</span><span><Sparkles size={15}/> Inteligência artificial</span></div>
        </div>
        <div className="hero-orb"><div className="orb-inner"><Sparkles size={44}/></div><span className="orbit orbit-one"/><span className="orbit orbit-two"/></div>
      </section>

      {!isSupabaseConfigured ? <div className="notice">Configure as variáveis do Supabase no arquivo .env para começar.</div> :
        !userEmail ? <section className="auth-card">
          <div><p className="eyebrow">COMECE AGORA</p><h2>Entre na sua conta</h2><p className="muted">Acesse seu espaço pessoal ou crie uma conta.</p></div>
          <form onSubmit={signIn} className="auth-form">
            <input type="email" placeholder="Seu e-mail" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} required />
            <input type="password" placeholder="Sua senha" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} minLength={6} required />
            <div className="auth-buttons"><button className="primary" type="submit">Entrar</button><button className="secondary" type="button" onClick={() => { if (authEmail && authPassword.length >= 6) void supabase?.auth.signUp({ email: authEmail, password: authPassword }).then(({ error }) => setNotice(error ? error.message : "Cadastro enviado. Confira seu e-mail.")); else setNotice("Informe e-mail e senha com pelo menos 6 caracteres."); }}>Criar conta</button></div>
          </form>
        </section> : <section className="workspace">
          <div className="welcome-row"><div><p className="eyebrow">SEU PAINEL</p><h2>Vamos deixar o dia mais leve.</h2></div><span className="signed-in">Conectado como {userEmail}</span></div>
          {notice && <p className="notice">{notice}</p>}
          <div className="dashboard-grid">
            <article className="panel tasks-panel"><div className="panel-heading"><span className="panel-icon lilac"><ListTodo /></span><div><h3>Minhas tarefas</h3><p>Não deixe nada passar.</p></div></div>
              <form className="quick-add" onSubmit={addTask}><input value={taskText} onChange={(e) => setTaskText(e.target.value)} placeholder="Adicionar uma tarefa..." /><button aria-label="Adicionar tarefa"><Plus size={18}/></button></form>
              <div className="item-list">{tasks.map((task) => <button className="list-item" key={task.id} onClick={() => void toggleTask(task)}><span className={task.completed ? "check done" : "check"}>{task.completed && <Check size={13}/>}</span><span className={task.completed ? "completed" : ""}>{task.title}</span></button>)}{tasks.length === 0 && <p className="empty">Suas tarefas aparecerão aqui.</p>}</div>
            </article>
            <article className="panel"><div className="panel-heading"><span className="panel-icon peach"><ShoppingBasket /></span><div><h3>Lista de compras</h3><p>O que está faltando?</p></div></div>
              <form className="quick-add" onSubmit={addShoppingItem}><input value={shoppingText} onChange={(e) => setShoppingText(e.target.value)} placeholder="Adicionar item..." /><button aria-label="Adicionar item"><Plus size={18}/></button></form>
              <div className="item-list">{shopping.map((item) => <div className="list-item" key={item.id}><span className={item.purchased ? "check done" : "check"}>{item.purchased && <Check size={13}/>}</span><span>{item.name}</span></div>)}{shopping.length === 0 && <p className="empty">Sua lista aparecerá aqui.</p>}</div>
            </article>
            <article className="panel small-panel"><span className="panel-icon blue"><CalendarDays /></span><h3>Google Agenda</h3><p>{googleConnected ? "Conta Google conectada." : "Conecte sua conta para sincronizar compromissos."}</p><button className="secondary integration-button" onClick={() => void connectGoogle()}>{googleConnected ? "Reconectar Google" : "Conectar Google Agenda"}</button></article>
            <article className="panel small-panel"><span className="panel-icon green"><MessageCircle /></span><h3>WhatsApp</h3><p>Cadastre seu número com DDI e DDD para vincular a conta.</p><div className="quick-add"><input value={whatsPhone} onChange={(e) => setWhatsPhone(e.target.value)} placeholder="55 + DDD + número" /><button type="button" aria-label="Salvar WhatsApp" onClick={() => void saveWhatsPhone()}><Check size={18}/></button></div></article>
          </div>
          <div className="coming-soon"><CheckCircle2 size={18}/> Seu espaço pessoal está pronto para evoluir.</div>
        </section>}
      <footer>Feito para simplificar. <strong>KARINE</strong></footer>
    </main>
  );
}
