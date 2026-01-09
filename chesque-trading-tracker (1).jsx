import React, { useState, useEffect, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { TrendingUp, TrendingDown, Target, DollarSign, Calendar, Plus, Settings, BarChart3, BookOpen, Calculator, Home, ChevronRight, X, Check, AlertTriangle, AlertCircle, Wallet, FileText, Shield, Upload, RefreshCw, Copy } from 'lucide-react';

// ============================================
// CONFIGURAÇÕES E REGRAS YLOS
// ============================================
const YLOS_RULES = {
  minTradingDays: 10,
  minWinningDays: 7,
  minDayProfit: 50,
  maxDayPercent: 40,
  maxStopMultiplier: 5,
  maxPriceAverage: 3,
  withdrawFirst4Percent: 50,
  inactivityDays: 30,
  maxDaysNoWithdraw: 60,
  profitSplit: [
    { limit: 15000, traderPercent: 100 },
    { limit: 30000, traderPercent: 90 },
    { limit: Infinity, traderPercent: 80 }
  ]
};

const CUSHION_BY_ACCOUNT = {
  '25K': 1500,
  '50K': 2600,
  '100K': 3000,
  '150K': 5000,
  '250K': 6500,
  '300K': 7500
};

// Valor do tick por ativo
const TICK_VALUES = {
  'MNQ': 0.50,   // $0.50 por 0.25 pontos = $2 por ponto
  'NQ': 5.00,   // $5.00 por 0.25 pontos = $20 por ponto
  'MES': 1.25,  // $1.25 por 0.25 pontos = $5 por ponto
  'ES': 12.50,  // $12.50 por 0.25 pontos = $50 por ponto
};

// ============================================
// DADOS INICIAIS
// ============================================
const INITIAL_ACCOUNTS = [
  { id: 1, name: 'Master 50K', type: 'master', size: '50K', status: 'funded', balance: 50000, startBalance: 50000, drawdownLimit: 2500, cushionTarget: 2600, cushionCurrent: 0, pnl: 0, totalWithdrawn: 0, withdrawCount: 0, lastWithdrawDate: null, fundedDate: '2025-12-08' },
  { id: 2, name: 'Replica 1 (25K)', type: 'replica', size: '25K', status: 'pending', balance: 25000, startBalance: 25000, drawdownLimit: 1500, cushionTarget: 1500, cushionCurrent: 0, pnl: 0, totalWithdrawn: 0, withdrawCount: 0, lastWithdrawDate: null, fundedDate: null },
  { id: 3, name: 'Replica 2 (25K)', type: 'replica', size: '25K', status: 'pending', balance: 25000, startBalance: 25000, drawdownLimit: 1500, cushionTarget: 1500, cushionCurrent: 0, pnl: 0, totalWithdrawn: 0, withdrawCount: 0, lastWithdrawDate: null, fundedDate: null },
];

const INITIAL_STRATEGY = {
  phases: [
    { id: 1, name: 'Fase 1: Validação', accounts: 3, cost: 158.50, replicator: 25, target: 300, status: 'active', criteria: { fundedAccounts: 3, profitDays: 10, minProfit: 1000 } },
    { id: 2, name: 'Fase 2: Expansão', accounts: 5, cost: 333.75, replicator: 59, target: 500, status: 'pending', criteria: { fundedAccounts: 5, profitDays: 15, minProfit: 3000 } },
    { id: 3, name: 'Fase 3: Escala', accounts: 10, cost: 667.50, replicator: 109, target: 1000, status: 'pending', criteria: { fundedAccounts: 10, profitDays: 20, minProfit: 6000 } },
  ],
  currentPhase: 1,
  dailyTarget: 300,
  perAccountTarget: 100,
};

// ============================================
// PARSER DE CSV DO BLACKARROW (OPERAÇÕES)
// ============================================
const parseBlackArrowCSV = (csvText) => {
  const lines = csvText.split('\n').filter(line => line.trim());
  if (lines.length < 2) return { trades: [], summary: null, error: 'Arquivo vazio' };

  // Detectar formato (Operações ou Ordens)
  const isOperacoesFormat = lines.some(l => l.includes('Res. Opera') || l.includes('Res. Intervalo'));
  
  if (isOperacoesFormat) {
    return parseOperacoesFormat(lines);
  } else {
    return parseOrdensFormat(lines);
  }
};

// Parser para formato OPERAÇÕES (preferido - trades já fechados)
const parseOperacoesFormat = (lines) => {
  const trades = [];
  const metadata = { conta: '', titular: '', data: '', dataInicial: '', dataFinal: '' };
  
  // Taxa de comissão por contrato (roundtrip) - $1.30 conforme BlackArrow
  const COMISSAO_POR_CONTRATO = 1.30;
  
  // Extrair metadados das primeiras linhas
  for (let i = 0; i < Math.min(6, lines.length); i++) {
    const line = lines[i];
    if (line.startsWith('Conta:')) metadata.conta = line.replace('Conta:', '').trim();
    if (line.startsWith('Titular:')) metadata.titular = line.replace('Titular:', '').trim();
    if (line.startsWith('Data:')) metadata.data = line.replace('Data:', '').trim();
    if (line.startsWith('Data Inicial:')) metadata.dataInicial = line.replace('Data Inicial:', '').trim();
    if (line.startsWith('Data Final:')) metadata.dataFinal = line.replace('Data Final:', '').trim();
  }

  // Encontrar linha de headers
  let headerIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('Ativo;') || lines[i].includes('Ativo,')) {
      headerIndex = i;
      break;
    }
  }
  
  if (headerIndex === -1) return { trades: [], summary: null, error: 'Headers não encontrados' };

  const separator = lines[headerIndex].includes(';') ? ';' : ',';

  const IDX = {
    ativo: 0,
    abertura: 1,
    fechamento: 2,
    tempoOpe: 3,
    qtdCompra: 4,
    qtdVenda: 5,
    lado: 6,
    precoCompra: 7,
    precoVenda: 8,
    medio: 12,
    resOperacao: 15,
    drawdown: 17,
    total: 19
  };

  // Parsear cada linha de operação
  const dailyPnL = {};
  let totalContratos = 0;
  
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const values = lines[i].split(separator);
    if (values.length < 10) continue;

    const ativo = values[IDX.ativo]?.trim() || '';
    if (!ativo) continue;

    // Usar data de FECHAMENTO (como a Ylos calcula o P&L diário)
    const fechamentoStr = values[IDX.fechamento]?.trim() || '';
    const dateMatch = fechamentoStr.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!dateMatch) continue;
    const date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`; // yyyy-mm-dd

    const timeMatch = fechamentoStr.match(/(\d{2}):(\d{2}):(\d{2})/);
    const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : '00:00';

    const qtdCompra = parseInt(values[IDX.qtdCompra]?.replace(/\D/g, '')) || 0;
    const qtdVenda = parseInt(values[IDX.qtdVenda]?.replace(/\D/g, '')) || 0;
    const lado = values[IDX.lado]?.trim() || (qtdCompra > 0 ? 'C' : 'V');
    const contracts = Math.max(qtdCompra, qtdVenda);
    
    totalContratos += contracts;

    const parsePrice = (str) => {
      if (!str) return 0;
      return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
    };
    const precoCompra = parsePrice(values[IDX.precoCompra]);
    const precoVenda = parsePrice(values[IDX.precoVenda]);

    const parsePnL = (str) => {
      if (!str) return 0;
      const clean = str.replace(/[^\d,.-]/g, '').replace(',', '.');
      return parseFloat(clean) || 0;
    };
    const pnlBruto = parsePnL(values[IDX.resOperacao]);
    
    // Comissão do trade
    const comissao = contracts * COMISSAO_POR_CONTRATO;
    const pnlLiquido = pnlBruto - comissao;

    const medioVal = values[IDX.medio]?.trim().toLowerCase() || '';
    const usouMedio = medioVal.includes('sim');

    const drawdown = parsePnL(values[IDX.drawdown]);

    const trade = {
      id: Date.now() + trades.length + Math.random(),
      date,
      time,
      ativo,
      lado: lado === 'C' ? 'LONG' : 'SHORT',
      contracts,
      entryPrice: precoCompra,
      exitPrice: precoVenda,
      pnlBruto,
      comissao,
      pnl: pnlLiquido,
      usouMedio,
      drawdown,
      duration: values[IDX.tempoOpe]?.trim() || ''
    };

    trades.push(trade);

    // Acumular P&L diário (líquido)
    if (!dailyPnL[date]) dailyPnL[date] = { bruto: 0, comissao: 0, liquido: 0 };
    dailyPnL[date].bruto += pnlBruto;
    dailyPnL[date].comissao += comissao;
    dailyPnL[date].liquido += pnlLiquido;
  }

  // Criar resumo diário
  const dailySummary = Object.entries(dailyPnL).map(([date, data]) => ({
    date,
    pnlBruto: parseFloat(data.bruto.toFixed(2)),
    comissao: parseFloat(data.comissao.toFixed(2)),
    pnl: parseFloat(data.liquido.toFixed(2)),
    trades: trades.filter(t => t.date === date).length,
    isValid: data.liquido >= YLOS_RULES.minDayProfit
  }));

  // Calcular estatísticas
  const totalPnLBruto = trades.reduce((sum, t) => sum + t.pnlBruto, 0);
  const totalComissoes = trades.reduce((sum, t) => sum + t.comissao, 0);
  const totalPnL = trades.reduce((sum, t) => sum + t.pnl, 0);
  const winningTrades = trades.filter(t => t.pnl > 0);
  const losingTrades = trades.filter(t => t.pnl < 0);
  const tradesComMedio = trades.filter(t => t.usouMedio);

  const summary = {
    metadata,
    totalTrades: trades.length,
    totalContratos,
    totalPnLBruto: parseFloat(totalPnLBruto.toFixed(2)),
    totalComissoes: parseFloat(totalComissoes.toFixed(2)),
    totalPnL: parseFloat(totalPnL.toFixed(2)),
    winningTrades: winningTrades.length,
    losingTrades: losingTrades.length,
    winRate: trades.length > 0 ? ((winningTrades.length / trades.length) * 100).toFixed(1) : 0,
    avgWin: winningTrades.length > 0 ? parseFloat((winningTrades.reduce((s, t) => s + t.pnl, 0) / winningTrades.length).toFixed(2)) : 0,
    avgLoss: losingTrades.length > 0 ? parseFloat((losingTrades.reduce((s, t) => s + t.pnl, 0) / losingTrades.length).toFixed(2)) : 0,
    largestWin: winningTrades.length > 0 ? Math.max(...winningTrades.map(t => t.pnl)) : 0,
    largestLoss: losingTrades.length > 0 ? Math.min(...losingTrades.map(t => t.pnl)) : 0,
    tradingDays: dailySummary.length,
    winningDays: dailySummary.filter(d => d.isValid).length,
    tradesComMedio: tradesComMedio.length,
    dailySummary
  };

  // Verificar regras (usando P&L líquido)
  const bestDay = dailySummary.length > 0 ? Math.max(...dailySummary.map(d => d.pnl)) : 0;
  const bestDayPercent = totalPnL > 0 ? (bestDay / totalPnL) * 100 : 0;
  const avgLossAbs = Math.abs(summary.avgLoss);
  const maxLossAbs = Math.abs(summary.largestLoss);

  summary.rules = {
    rule40: {
      valid: bestDayPercent <= 40 || totalPnL <= 0,
      value: bestDayPercent.toFixed(1),
      message: `Melhor dia: ${bestDayPercent.toFixed(1)}% do total`
    },
    ruleMedian: {
      valid: maxLossAbs <= avgLossAbs * 5 || losingTrades.length === 0,
      value: maxLossAbs.toFixed(2),
      limit: (avgLossAbs * 5).toFixed(2),
      message: `Maior stop: $${maxLossAbs.toFixed(2)} (limite: $${(avgLossAbs * 5).toFixed(2)})`
    },
    ruleMedio: {
      valid: true,
      value: tradesComMedio.length,
      message: `${tradesComMedio.length} trade(s) com preço médio`
    },
    tradingDays: {
      valid: summary.tradingDays >= 10,
      value: summary.tradingDays,
      message: `${summary.tradingDays}/10 dias operados`
    },
    winningDays: {
      valid: summary.winningDays >= 7,
      value: summary.winningDays,
      message: `${summary.winningDays}/7 winning days`
    }
  };

  return { trades, summary, dailySummary, metadata, error: null };
};

// Parser para formato ORDENS (fallback)
const parseOrdensFormat = (lines) => {
  const trades = [];
  const separator = lines[1]?.includes(';') ? ';' : ',';
  
  // Encontrar header
  let headerIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes('ativo') && lines[i].toLowerCase().includes('lado')) {
      headerIndex = i;
      break;
    }
  }
  
  if (headerIndex === -1) return { trades: [], summary: null, error: 'Headers não encontrados' };

  const headers = lines[headerIndex].split(separator).map(h => 
    h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')
  );

  // Este é um parser simplificado para ordens
  // Retorna um erro sugerindo usar o formato de Operações
  return { 
    trades: [], 
    summary: null, 
    error: 'Formato de Ordens detectado. Por favor, exporte usando a aba "Operações" no BlackArrow para melhor precisão.' 
  };
};

// ============================================
// COMPONENTE PRINCIPAL
// ============================================
export default function ChesqueTracker() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [accounts, setAccounts] = useState(INITIAL_ACCOUNTS);
  const [trades, setTrades] = useState([]);
  const [dailyLog, setDailyLog] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [strategy, setStrategy] = useState(INITIAL_STRATEGY);
  const [showAddTrade, setShowAddTrade] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetStep, setResetStep] = useState(0);
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [uploadResult, setUploadResult] = useState(null);
  const [replicateToAccounts, setReplicateToAccounts] = useState([]);
  const fileInputRef = useRef(null);

  // Função para resetar dados (NÃO reseta Financeiro - saques e despesas)
  const executeReset = async () => {
    // Manter saques e despesas atuais
    const currentWithdrawals = withdrawals;
    const currentExpenses = expenses;
    
    // Resetar apenas contas, trades, dailyLog e strategy
    setAccounts(INITIAL_ACCOUNTS);
    setTrades([]);
    setDailyLog([]);
    setStrategy(INITIAL_STRATEGY);
    
    // Manter saques e despesas
    // (não precisa fazer nada, já estão mantidos)
    
    // Salvar dados com financeiro preservado
    const dataToSave = {
      accounts: INITIAL_ACCOUNTS,
      trades: [],
      dailyLog: [],
      withdrawals: currentWithdrawals,
      expenses: currentExpenses,
      strategy: INITIAL_STRATEGY
    };
    
    try {
      await window.storage?.set('chesque-data-v6', JSON.stringify(dataToSave));
    } catch (e) {
      try {
        localStorage.setItem('chesque-data-v6', JSON.stringify(dataToSave));
      } catch (e2) {}
    }
    
    setShowResetConfirm(false);
    setResetStep(0);
  };

  // Abrir modal de confirmação de reset
  const resetAllData = () => {
    setResetStep(1);
    setShowResetConfirm(true);
  };

  // Carregar dados (ou começar limpo se não houver dados)
  useEffect(() => {
    const loadData = async () => {
      let loaded = false;
      
      try {
        const saved = await window.storage?.get('chesque-data-v6');
        if (saved?.value) {
          const data = JSON.parse(saved.value);
          if (data.accounts) setAccounts(data.accounts);
          if (data.trades) setTrades(data.trades);
          if (data.dailyLog) setDailyLog(data.dailyLog);
          if (data.withdrawals) setWithdrawals(data.withdrawals);
          if (data.expenses) setExpenses(data.expenses);
          if (data.strategy) setStrategy(data.strategy);
          loaded = true;
        }
      } catch (e) {
        try {
          const saved = localStorage.getItem('chesque-data-v6');
          if (saved) {
            const data = JSON.parse(saved);
            if (data.accounts) setAccounts(data.accounts);
            if (data.trades) setTrades(data.trades);
            if (data.dailyLog) setDailyLog(data.dailyLog);
            if (data.withdrawals) setWithdrawals(data.withdrawals);
            if (data.expenses) setExpenses(data.expenses);
            if (data.strategy) setStrategy(data.strategy);
            loaded = true;
          }
        } catch (e2) {}
      }
      
      // Se não carregou nada, usar dados iniciais limpos
      if (!loaded) {
        setAccounts(INITIAL_ACCOUNTS);
        setTrades([]);
        setDailyLog([]);
        setWithdrawals([]);
        setExpenses([]);
      }
    };
    loadData();
  }, []);

  // Salvar dados
  const saveData = async (data) => {
    const toSave = data || { accounts, trades, dailyLog, withdrawals, expenses, strategy };
    try {
      await window.storage?.set('chesque-data-v6', JSON.stringify(toSave));
    } catch (e) {
      try {
        localStorage.setItem('chesque-data-v6', JSON.stringify(toSave));
      } catch (e2) {
        console.log('Could not save');
      }
    }
  };

  // Auto-save quando dados mudam (exceto no primeiro render)
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    saveData({ accounts, trades, dailyLog, withdrawals, expenses, strategy });
  }, [accounts, trades, dailyLog, withdrawals, expenses, strategy]);

  // Handler de upload de arquivo
  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target.result;
      const result = parseBlackArrowCSV(content);
      setUploadResult(result);
    };
    reader.readAsText(file, 'UTF-8');
  };

  // Importar trades do upload
  const importTrades = () => {
    if (!uploadResult || !uploadResult.trades.length) return;

    const masterAccount = accounts.find(a => a.type === 'master');
    if (!masterAccount) return;

    // Adicionar trades à Master
    const newTrades = uploadResult.trades.map(t => ({
      ...t,
      accountId: masterAccount.id,
      imported: true
    }));

    // Replicar para contas selecionadas (funded ou challenge)
    const replicatedTrades = [];
    replicateToAccounts.forEach(accId => {
      const acc = accounts.find(a => a.id === accId);
      if (acc && (acc.status === 'funded' || acc.status === 'challenge')) {
        newTrades.forEach(t => {
          replicatedTrades.push({
            ...t,
            id: Date.now() + Math.random(),
            accountId: accId,
            replicated: true
          });
        });
      }
    });

    const allNewTrades = [...newTrades, ...replicatedTrades];
    const updatedTrades = [...trades, ...allNewTrades];
    setTrades(updatedTrades);

    // Atualizar dailyLog
    const newDailyLogs = [];
    uploadResult.dailySummary.forEach(day => {
      // Master
      newDailyLogs.push({
        date: day.date,
        accountId: masterAccount.id,
        pnl: day.pnl,
        trades: day.trades
      });
      // Réplicas (funded ou challenge)
      replicateToAccounts.forEach(accId => {
        const acc = accounts.find(a => a.id === accId);
        if (acc && (acc.status === 'funded' || acc.status === 'challenge')) {
          newDailyLogs.push({
            date: day.date,
            accountId: accId,
            pnl: day.pnl,
            trades: day.trades
          });
        }
      });
    });

    const updatedDailyLog = [...dailyLog, ...newDailyLogs];
    setDailyLog(updatedDailyLog);

    // Atualizar saldos das contas
    const totalPnL = uploadResult.summary.totalPnL;
    const updatedAccounts = accounts.map(acc => {
      if (acc.id === masterAccount.id || replicateToAccounts.includes(acc.id)) {
        const newPnl = acc.pnl + totalPnL;
        return {
          ...acc,
          pnl: newPnl,
          cushionCurrent: Math.max(0, Math.min(newPnl, acc.cushionTarget)),
          balance: acc.startBalance + newPnl
        };
      }
      return acc;
    });
    setAccounts(updatedAccounts);

    // Limpar estado do upload
    setShowUpload(false);
    setUploadResult(null);
    setReplicateToAccounts([]);
  };

  // Funções de cálculo
  const calculateAccountMetrics = (accountId, fromDate = null) => {
    const accountTrades = trades.filter(t => {
      if (t.accountId !== accountId) return false;
      if (fromDate && new Date(t.date) < new Date(fromDate)) return false;
      return true;
    });

    const accountDays = dailyLog.filter(d => {
      if (d.accountId !== accountId) return false;
      if (fromDate && new Date(d.date) < new Date(fromDate)) return false;
      return true;
    });

    const tradingDays = accountDays.length;
    const winningDays = accountDays.filter(d => d.pnl >= YLOS_RULES.minDayProfit).length;
    const totalProfit = accountDays.reduce((sum, d) => sum + d.pnl, 0);
    const bestDay = accountDays.length > 0 ? Math.max(...accountDays.map(d => d.pnl)) : 0;
    const bestDayPercent = totalProfit > 0 ? (bestDay / totalProfit) * 100 : 0;
    const rule40Valid = bestDayPercent <= YLOS_RULES.maxDayPercent;

    const lossTrades = accountTrades.filter(t => t.pnl < 0);
    const avgLoss = lossTrades.length > 0 
      ? Math.abs(lossTrades.reduce((sum, t) => sum + t.pnl, 0) / lossTrades.length)
      : 0;
    const maxLoss = lossTrades.length > 0 
      ? Math.abs(Math.min(...lossTrades.map(t => t.pnl)))
      : 0;
    const medianLimit = avgLoss * YLOS_RULES.maxStopMultiplier;
    const ruleMedianValid = maxLoss <= medianLimit || lossTrades.length === 0;

    return {
      tradingDays,
      winningDays,
      totalProfit,
      bestDay,
      bestDayPercent,
      rule40Valid,
      avgLoss,
      maxLoss,
      medianLimit,
      ruleMedianValid,
      canRequestWithdraw: tradingDays >= YLOS_RULES.minTradingDays && 
                          winningDays >= YLOS_RULES.minWinningDays &&
                          rule40Valid && ruleMedianValid
    };
  };

  const calculateWithdrawable = (account) => {
    if (account.status !== 'funded') return 0;
    const aboveCushion = account.pnl - account.cushionTarget;
    if (aboveCushion <= 0) return 0;
    const maxPercent = account.withdrawCount < 4 ? YLOS_RULES.withdrawFirst4Percent : 100;
    return Math.max(0, (aboveCushion * maxPercent) / 100);
  };

  const calculateProfitSplit = (amount, totalWithdrawn) => {
    let remaining = amount;
    let traderAmount = 0;
    let currentTotal = totalWithdrawn;

    for (const tier of YLOS_RULES.profitSplit) {
      const tierSpace = tier.limit - currentTotal;
      if (tierSpace <= 0) continue;
      const inThisTier = Math.min(remaining, tierSpace);
      traderAmount += inThisTier * (tier.traderPercent / 100);
      remaining -= inThisTier;
      currentTotal += inThisTier;
      if (remaining <= 0) break;
    }

    return { gross: amount, net: traderAmount, fee: amount - traderAmount };
  };

  const checkRuleAlerts = (accountId) => {
    const account = accounts.find(a => a.id === accountId);
    if (!account || account.status !== 'funded') return [];

    const metrics = calculateAccountMetrics(accountId, account.lastWithdrawDate);
    const alerts = [];

    if (!metrics.rule40Valid) {
      alerts.push({ type: 'error', rule: '40%', message: `Melhor dia (${metrics.bestDayPercent.toFixed(1)}%) excede 40%` });
    }
    if (!metrics.ruleMedianValid) {
      alerts.push({ type: 'error', rule: 'Mediana', message: `Maior stop ($${metrics.maxLoss.toFixed(2)}) excede limite` });
    }
    if (metrics.tradingDays < YLOS_RULES.minTradingDays) {
      alerts.push({ type: 'warning', rule: 'Dias', message: `${metrics.tradingDays}/${YLOS_RULES.minTradingDays} dias operados` });
    }
    if (metrics.winningDays < YLOS_RULES.minWinningDays) {
      alerts.push({ type: 'warning', rule: 'Winning Days', message: `${metrics.winningDays}/${YLOS_RULES.minWinningDays} winning days` });
    }
    if (account.cushionCurrent < account.cushionTarget) {
      const percent = ((account.cushionCurrent / account.cushionTarget) * 100).toFixed(0);
      alerts.push({ type: 'info', rule: 'Colchão', message: `${percent}% completo` });
    }

    return alerts;
  };

  // Métricas globais
  const totalPnL = accounts.reduce((sum, acc) => sum + acc.pnl, 0);
  const activeAccounts = accounts.filter(a => a.status === 'funded' || a.status === 'challenge').length;
  const fundedAccounts = accounts.filter(a => a.status === 'funded').length;
  const totalWithdrawn = withdrawals.reduce((sum, w) => sum + w.netAmount, 0);
  
  // Dias operados = datas ÚNICAS no dailyLog
  const uniqueDates = [...new Set(dailyLog.map(d => d.date))];
  
  // Winning days = dias únicos com P&L >= $50 (pega o P&L de uma conta só por dia, já que são replicados)
  const profitDays = uniqueDates.filter(date => {
    const dayEntry = dailyLog.find(d => d.date === date);
    return dayEntry && dayEntry.pnl >= YLOS_RULES.minDayProfit;
  }).length;
  
  // Determinar fase atual baseado em contas ativas (funded + challenge)
  const getCurrentPhase = () => {
    if (activeAccounts >= 10) return 3;
    if (activeAccounts >= 5) return 2;
    return 1;
  };
  const currentPhaseNumber = getCurrentPhase();

  // ============================================
  // COMPONENTES
  // ============================================
  const Navigation = () => (
    <nav className="fixed left-0 top-0 h-full w-20 bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 flex flex-col items-center py-6 gap-2 border-r border-emerald-500/20 z-50">
      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center mb-8 shadow-lg shadow-emerald-500/30">
        <TrendingUp className="w-6 h-6 text-white" />
      </div>
      {[
        { id: 'dashboard', icon: Home, label: 'Dashboard' },
        { id: 'accounts', icon: DollarSign, label: 'Contas' },
        { id: 'journal', icon: BookOpen, label: 'Diário' },
        { id: 'withdrawals', icon: Wallet, label: 'Financeiro' },
        { id: 'rules', icon: Shield, label: 'Regras' },
        { id: 'calculator', icon: Calculator, label: 'Calc' },
      ].map(item => (
        <button
          key={item.id}
          onClick={() => setActiveTab(item.id)}
          className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-300 ${
            activeTab === item.id 
              ? 'bg-emerald-500/20 text-emerald-400 shadow-lg shadow-emerald-500/20' 
              : 'text-slate-500 hover:text-emerald-400 hover:bg-slate-800'
          }`}
        >
          <item.icon className="w-5 h-5" />
          <span className="text-[10px] font-medium">{item.label}</span>
        </button>
      ))}
    </nav>
  );

  const StatCard = ({ title, value, subtitle, icon: Icon, trend, color = 'emerald' }) => (
    <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-5 border border-slate-700/50 hover:border-emerald-500/30 transition-all">
      <div className="flex justify-between items-start mb-3">
        <span className="text-slate-400 text-sm font-medium">{title}</span>
        <div className={`w-10 h-10 rounded-xl bg-${color}-500/20 flex items-center justify-center`}>
          <Icon className={`w-5 h-5 text-${color}-400`} />
        </div>
      </div>
      <div className={`text-2xl font-bold ${trend === 'up' ? 'text-emerald-400' : trend === 'down' ? 'text-red-400' : 'text-white'}`}>
        {value}
      </div>
      {subtitle && <div className="text-slate-500 text-sm mt-1">{subtitle}</div>}
    </div>
  );

  const RuleAlert = ({ alert }) => {
    const colors = {
      error: 'bg-red-500/10 border-red-500/30 text-red-400',
      warning: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400',
      info: 'bg-blue-500/10 border-blue-500/30 text-blue-400',
      success: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
    };
    const icons = { error: AlertCircle, warning: AlertTriangle, info: AlertCircle, success: Check };
    const Icon = icons[alert.type];
    
    return (
      <div className={`flex items-center gap-3 p-3 rounded-lg border ${colors[alert.type]}`}>
        <Icon className="w-4 h-4 flex-shrink-0" />
        <div className="flex-1">
          <span className="font-medium">{alert.rule}:</span> {alert.message}
        </div>
      </div>
    );
  };

  // ============================================
  // TAB: DASHBOARD
  // ============================================
  const Dashboard = () => {
    const allAlerts = accounts
      .filter(a => a.status === 'funded')
      .flatMap(a => checkRuleAlerts(a.id).map(alert => ({ ...alert, account: a.name })));

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-white mb-1">Chesque Trading Tracker</h1>
            <p className="text-slate-400">Black Arrow • Estratégia de Replicação</p>
          </div>
          <div className="flex gap-3">
            <button 
              onClick={() => setShowUpload(true)}
              className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl font-medium flex items-center gap-2 transition-all shadow-lg shadow-blue-500/30"
            >
              <Upload className="w-4 h-4" /> Upload Relatório
            </button>
            <button 
              onClick={() => setShowAddTrade(true)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center gap-2 transition-all shadow-lg shadow-emerald-500/30"
            >
              <Plus className="w-4 h-4" /> Novo Trade
            </button>
          </div>
        </div>

        {allAlerts.length > 0 && (
          <div className="bg-slate-800/50 rounded-2xl p-4 border border-slate-700/50">
            <h3 className="text-white font-medium mb-3 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-yellow-400" />
              Alertas de Regras
            </h3>
            <div className="space-y-2 max-h-32 overflow-y-auto">
              {allAlerts.slice(0, 5).map((alert, i) => (
                <div key={i} className="text-sm">
                  <span className="text-slate-500">{alert.account}:</span>{' '}
                  <span className={alert.type === 'error' ? 'text-red-400' : alert.type === 'warning' ? 'text-yellow-400' : 'text-blue-400'}>
                    {alert.rule} - {alert.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-4 gap-4">
          <StatCard title="P&L Total" value={`$${totalPnL.toLocaleString('en-US', {minimumFractionDigits: 2})}`} subtitle="Todas as contas" icon={DollarSign} trend={totalPnL >= 0 ? 'up' : 'down'} />
          <StatCard title="Total Sacado" value={`$${totalWithdrawn.toLocaleString('en-US', {minimumFractionDigits: 2})}`} subtitle={`${withdrawals.length} saques`} icon={Wallet} color="blue" />
          <StatCard title="Contas Ativas" value={`${activeAccounts}/${accounts.length}`} subtitle={`Fase ${currentPhaseNumber}`} icon={Target} color="purple" />
          <StatCard title="Dias Operados" value={`${uniqueDates.length}`} subtitle={`${profitDays} winning days`} icon={Calendar} trend="up" />
        </div>

        {/* Progresso de Estratégia */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">📈 Progresso de Estratégia</h3>
          <div className="grid grid-cols-3 gap-4">
            {[
              { fase: 1, nome: 'Validação', contas: 3 },
              { fase: 2, nome: 'Expansão', contas: 5 },
              { fase: 3, nome: 'Escala', contas: '10+' }
            ].map(item => {
              const isActive = currentPhaseNumber === item.fase;
              const isCompleted = currentPhaseNumber > item.fase;
              return (
                <div 
                  key={item.fase}
                  className={`rounded-xl p-4 border transition-all ${
                    isActive ? 'bg-emerald-500/10 border-emerald-500/50' : 
                    isCompleted ? 'bg-blue-500/10 border-blue-500/30' : 
                    'bg-slate-800/50 border-slate-700/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className={`text-xs font-medium px-2 py-1 rounded ${
                      isActive ? 'bg-emerald-500/20 text-emerald-400' : 
                      isCompleted ? 'bg-blue-500/20 text-blue-400' : 
                      'bg-slate-700 text-slate-400'
                    }`}>
                      {isActive ? '● ATUAL' : isCompleted ? '✓ COMPLETA' : 'PENDENTE'}
                    </span>
                  </div>
                  <h4 className={`font-semibold ${isActive ? 'text-emerald-400' : isCompleted ? 'text-blue-400' : 'text-slate-400'}`}>
                    Fase {item.fase}: {item.nome}
                  </h4>
                  <p className="text-slate-500 text-sm mt-1">{item.contas} contas</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {accounts.map(account => {
            const metrics = (account.status === 'funded' || account.status === 'challenge') ? calculateAccountMetrics(account.id, account.lastWithdrawDate) : null;
            const withdrawable = calculateWithdrawable(account);
            const cushionPercent = (account.cushionCurrent / account.cushionTarget * 100).toFixed(0);
            
            return (
              <div 
                key={account.id}
                className={`bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-4 border transition-all cursor-pointer hover:scale-[1.02] ${
                  account.type === 'master' ? 'border-emerald-500/50' : 'border-slate-700/50'
                }`}
                onClick={() => { setSelectedAccount(account); setActiveTab('accounts'); }}
              >
                <div className="flex justify-between items-start mb-3">
                  <div>
                    <h4 className="text-white font-medium">{account.name}</h4>
                    <span className={`text-xs px-2 py-0.5 rounded ${
                      account.status === 'funded' ? 'bg-emerald-500/20 text-emerald-400' :
                      account.status === 'challenge' ? 'bg-yellow-500/20 text-yellow-400' :
                      'bg-slate-700 text-slate-400'
                    }`}>{account.status.toUpperCase()}</span>
                  </div>
                  <div className={`text-lg font-bold ${account.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    ${account.pnl.toFixed(2)}
                  </div>
                </div>
                {(account.status === 'funded' || account.status === 'challenge') && metrics && (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Colchão</span>
                      <span className={cushionPercent >= 100 ? 'text-emerald-400' : 'text-yellow-400'}>{cushionPercent}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Winning Days</span>
                      <span className={metrics.winningDays >= 7 ? 'text-emerald-400' : 'text-white'}>{metrics.winningDays}/7</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Disponível</span>
                      <span className="text-emerald-400">${withdrawable.toFixed(2)}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">Curva de Equity</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailyLog.length > 0 ? 
                [...new Set(dailyLog.map(d => d.date))].sort().map(date => ({
                  date,
                  pnl: dailyLog.filter(d => d.date <= date).reduce((sum, x) => sum + x.pnl, 0)
                })) : [{ date: 'Início', pnl: 0 }]}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="date" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} />
                <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: '8px' }} />
                <Line type="monotone" dataKey="pnl" stroke="#10b981" strokeWidth={2} dot={false} name="P&L Acumulado" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    );
  };

  // ============================================
  // TAB: CONTAS
  // ============================================
  const AccountsTab = () => {
    const [editingAccount, setEditingAccount] = useState(null);
    const [showAddAccount, setShowAddAccount] = useState(false);
    const [newAccount, setNewAccount] = useState({
      name: '',
      size: '25K',
      type: 'replica',
      status: 'pending'
    });

    const updateAccount = (id, updates) => {
      const updated = accounts.map(a => a.id === id ? { ...a, ...updates } : a);
      setAccounts(updated);
    };

    // Adicionar nova conta
    const addAccount = () => {
      if (!newAccount.name.trim()) return;
      
      const cushion = CUSHION_BY_ACCOUNT[newAccount.size] || 1500;
      const startBalance = parseInt(newAccount.size.replace('K', '')) * 1000;
      
      const account = {
        id: Date.now(),
        name: newAccount.name,
        type: newAccount.type,
        size: newAccount.size,
        status: newAccount.status,
        balance: startBalance,
        startBalance: startBalance,
        drawdownLimit: cushion,
        cushionTarget: cushion,
        cushionCurrent: 0,
        pnl: 0,
        totalWithdrawn: 0,
        withdrawCount: 0,
        lastWithdrawDate: null,
        fundedDate: newAccount.status === 'funded' ? new Date().toISOString().split('T')[0] : null
      };
      
      setAccounts([...accounts, account]);
      setNewAccount({ name: '', size: '25K', type: 'replica', status: 'pending' });
      setShowAddAccount(false);
    };

    // Reativar conta suspensa (zera tudo)
    const reactivateAccount = (accountId) => {
      const account = accounts.find(a => a.id === accountId);
      if (!account) return;

      // Remover todos os trades e dailyLog dessa conta
      const updatedTrades = trades.filter(t => t.accountId !== accountId);
      const updatedDailyLog = dailyLog.filter(d => d.accountId !== accountId);
      
      setTrades(updatedTrades);
      setDailyLog(updatedDailyLog);

      // Zerar a conta
      const updatedAccounts = accounts.map(a => {
        if (a.id === accountId) {
          return {
            ...a,
            status: 'funded',
            pnl: 0,
            cushionCurrent: 0,
            balance: a.startBalance,
            totalWithdrawn: 0,
            withdrawCount: 0,
            lastWithdrawDate: null
          };
        }
        return a;
      });
      setAccounts(updatedAccounts);
    };

    // Excluir conta
    const deleteAccount = (accountId) => {
      // Remover trades e dailyLog da conta
      const updatedTrades = trades.filter(t => t.accountId !== accountId);
      const updatedDailyLog = dailyLog.filter(d => d.accountId !== accountId);
      const updatedWithdrawals = withdrawals.filter(w => w.accountId !== accountId);
      
      setTrades(updatedTrades);
      setDailyLog(updatedDailyLog);
      setWithdrawals(updatedWithdrawals);
      setAccounts(accounts.filter(a => a.id !== accountId));
    };

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-white">Controle de Contas</h1>
          <div className="flex gap-3">
            <button 
              onClick={() => setShowAddAccount(true)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nova Conta
            </button>
            <button 
              onClick={() => setShowUpload(true)}
              className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl font-medium flex items-center gap-2"
            >
              <Upload className="w-4 h-4" /> Upload Relatório
            </button>
          </div>
        </div>

        {accounts.map(account => {
          const metrics = (account.status === 'funded' || account.status === 'challenge' || account.status === 'suspended') ? calculateAccountMetrics(account.id, account.lastWithdrawDate) : null;
          const alerts = (account.status === 'funded' || account.status === 'challenge') ? checkRuleAlerts(account.id) : [];
          const withdrawable = calculateWithdrawable(account);
          const cushionPercent = Math.min(100, (account.cushionCurrent / account.cushionTarget * 100));

          return (
            <div key={account.id} className={`bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border transition-all ${
              account.status === 'suspended' ? 'border-red-500/50' :
              account.type === 'master' ? 'border-emerald-500/50' : 'border-slate-700/50'
            }`}>
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="text-xl font-semibold text-white">{account.name}</h3>
                    <span className={`px-2 py-1 rounded-lg text-xs font-medium ${
                      account.status === 'funded' ? 'bg-emerald-500/20 text-emerald-400' :
                      account.status === 'challenge' ? 'bg-yellow-500/20 text-yellow-400' :
                      account.status === 'suspended' ? 'bg-red-500/20 text-red-400' :
                      'bg-slate-700 text-slate-400'
                    }`}>{account.status.toUpperCase()}</span>
                    {account.type === 'master' && (
                      <span className="px-2 py-1 rounded-lg text-xs font-medium bg-blue-500/20 text-blue-400">MASTER</span>
                    )}
                  </div>
                  <p className="text-slate-400 text-sm">Conta {account.size} • Drawdown: ${account.drawdownLimit} • Saques: {account.withdrawCount}</p>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-bold ${account.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    ${account.pnl.toLocaleString('en-US', {minimumFractionDigits: 2})}
                  </div>
                  <div className="text-slate-400 text-sm">P&L Total</div>
                </div>
              </div>

              {account.status === 'suspended' && (
                <div className="mb-4 p-4 bg-red-500/10 border border-red-500/30 rounded-xl">
                  <div className="flex items-center gap-2 text-red-400 mb-2">
                    <AlertCircle className="w-5 h-5" />
                    <span className="font-medium">Conta Suspensa</span>
                  </div>
                  <p className="text-red-300 text-sm">Esta conta foi suspensa por quebrar regras de consistência. Você pode reativá-la zerada.</p>
                </div>
              )}

              {account.status !== 'suspended' && (
                <div className="mb-4">
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-slate-400">Colchão ({cushionPercent >= 100 ? '✓ Completo' : 'Em progresso'})</span>
                    <span className={cushionPercent >= 100 ? 'text-emerald-400' : 'text-white'}>
                      ${account.cushionCurrent.toFixed(2)} / ${account.cushionTarget}
                    </span>
                  </div>
                  <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${cushionPercent >= 100 ? 'bg-emerald-500' : 'bg-blue-500'}`}
                      style={{ width: `${cushionPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {(account.status === 'funded' || account.status === 'challenge') && metrics && (
                <div className="grid grid-cols-5 gap-4 mb-4">
                  <div className="bg-slate-800 rounded-xl p-3 text-center">
                    <div className="text-slate-400 text-xs mb-1">Dias Operados</div>
                    <div className={`text-lg font-bold ${metrics.tradingDays >= 10 ? 'text-emerald-400' : 'text-white'}`}>{metrics.tradingDays}/10</div>
                  </div>
                  <div className="bg-slate-800 rounded-xl p-3 text-center">
                    <div className="text-slate-400 text-xs mb-1">Winning Days</div>
                    <div className={`text-lg font-bold ${metrics.winningDays >= 7 ? 'text-emerald-400' : 'text-white'}`}>{metrics.winningDays}/7</div>
                  </div>
                  <div className="bg-slate-800 rounded-xl p-3 text-center">
                    <div className="text-slate-400 text-xs mb-1">Regra 40%</div>
                    <div className={`text-lg font-bold ${metrics.rule40Valid ? 'text-emerald-400' : 'text-red-400'}`}>{metrics.bestDayPercent.toFixed(0)}%</div>
                  </div>
                  <div className="bg-slate-800 rounded-xl p-3 text-center">
                    <div className="text-slate-400 text-xs mb-1">Mediana</div>
                    <div className={`text-lg font-bold ${metrics.ruleMedianValid ? 'text-emerald-400' : 'text-red-400'}`}>{metrics.ruleMedianValid ? '✓' : '✗'}</div>
                  </div>
                  <div className="bg-slate-800 rounded-xl p-3 text-center">
                    <div className="text-slate-400 text-xs mb-1">Disponível</div>
                    <div className="text-lg font-bold text-emerald-400">${withdrawable.toFixed(0)}</div>
                  </div>
                </div>
              )}

              {alerts.length > 0 && (
                <div className="space-y-2 mb-4">
                  {alerts.map((alert, i) => <RuleAlert key={i} alert={alert} />)}
                </div>
              )}

              <div className="flex gap-3">
                {account.status === 'suspended' ? (
                  <>
                    <button 
                      onClick={() => reactivateAccount(account.id)}
                      className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center gap-2"
                    >
                      <RefreshCw className="w-4 h-4" /> Reativar (Zerar)
                    </button>
                    <button 
                      onClick={() => deleteAccount(account.id)}
                      className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl font-medium flex items-center gap-2 border border-red-500/30"
                    >
                      <X className="w-4 h-4" /> Excluir
                    </button>
                  </>
                ) : (
                  <>
                    {account.status === 'funded' && withdrawable > 0 && metrics?.canRequestWithdraw && (
                      <div className="px-4 py-2 bg-emerald-500/20 text-emerald-400 rounded-xl font-medium flex items-center gap-2 border border-emerald-500/30">
                        <Wallet className="w-4 h-4" /> Disponível: ${withdrawable.toFixed(2)}
                      </div>
                    )}
                    <button onClick={() => setEditingAccount(account)}
                      className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium flex items-center gap-2">
                      <Settings className="w-4 h-4" /> Editar
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* Modal Adicionar Conta */}
        {showAddAccount && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-emerald-500/50">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">➕ Nova Conta</h3>
                <button onClick={() => setShowAddAccount(false)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Nome da Conta</label>
                  <input 
                    type="text" 
                    value={newAccount.name}
                    onChange={e => setNewAccount({...newAccount, name: e.target.value})}
                    placeholder="Ex: Replica 3 (25K)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Tamanho</label>
                    <select 
                      value={newAccount.size}
                      onChange={e => setNewAccount({...newAccount, size: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    >
                      <option value="25K">25K - Colchão $1,500</option>
                      <option value="50K">50K - Colchão $2,600</option>
                      <option value="100K">100K - Colchão $3,000</option>
                      <option value="150K">150K - Colchão $5,000</option>
                      <option value="250K">250K - Colchão $6,500</option>
                      <option value="300K">300K - Colchão $7,500</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Tipo</label>
                    <select 
                      value={newAccount.type}
                      onChange={e => setNewAccount({...newAccount, type: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    >
                      <option value="replica">Réplica</option>
                      <option value="master">Master</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Status Inicial</label>
                  <select 
                    value={newAccount.status}
                    onChange={e => setNewAccount({...newAccount, status: e.target.value})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  >
                    <option value="pending">Pendente</option>
                    <option value="challenge">Challenge</option>
                    <option value="funded">Funded</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button onClick={() => setShowAddAccount(false)} className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium">Cancelar</button>
                <button 
                  onClick={addAccount}
                  disabled={!newAccount.name.trim()}
                  className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-xl font-medium"
                >
                  Criar Conta
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Editar Conta */}
        {editingAccount && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-slate-700">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">Editar {editingAccount.name}</h3>
                <button onClick={() => setEditingAccount(null)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Status</label>
                  <select value={editingAccount.status}
                    onChange={e => setEditingAccount({...editingAccount, status: e.target.value})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white">
                    <option value="pending">Pendente</option>
                    <option value="challenge">Challenge</option>
                    <option value="funded">Funded</option>
                    <option value="suspended">Suspensa</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">P&L ($)</label>
                  <input type="number" step="0.01" value={editingAccount.pnl}
                    onChange={e => {
                      const pnl = parseFloat(e.target.value) || 0;
                      setEditingAccount({...editingAccount, pnl, cushionCurrent: Math.max(0, Math.min(pnl, editingAccount.cushionTarget)), balance: editingAccount.startBalance + pnl});
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  />
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button onClick={() => setEditingAccount(null)} className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium">Cancelar</button>
                <button onClick={() => { updateAccount(editingAccount.id, editingAccount); setEditingAccount(null); }}
                  className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium">Salvar</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================
  // TAB: DIÁRIO
  // ============================================
  const JournalTab = () => {
    const [newTrade, setNewTrade] = useState({
      date: new Date().toISOString().split('T')[0],
      accountId: accounts[0]?.id || 1,
      symbol: 'MNQH6',
      contracts: 2,
      pnl: 0,
      notes: ''
    });

    const addTrade = () => {
      const trade = { ...newTrade, id: Date.now() };
      const updatedTrades = [...trades, trade];
      setTrades(updatedTrades);

      const existingDay = dailyLog.find(d => d.date === trade.date && d.accountId === trade.accountId);
      let updatedLog;
      if (existingDay) {
        updatedLog = dailyLog.map(d => 
          (d.date === trade.date && d.accountId === trade.accountId)
            ? { ...d, pnl: d.pnl + trade.pnl, trades: d.trades + 1 }
            : d
        );
      } else {
        updatedLog = [...dailyLog, { date: trade.date, accountId: trade.accountId, pnl: trade.pnl, trades: 1 }];
      }
      setDailyLog(updatedLog);

      const account = accounts.find(a => a.id === trade.accountId);
      if (account) {
        const newPnl = account.pnl + trade.pnl;
        const updatedAccounts = accounts.map(a => 
          a.id === trade.accountId 
            ? { ...a, pnl: newPnl, cushionCurrent: Math.max(0, Math.min(newPnl, a.cushionTarget)), balance: a.startBalance + newPnl }
            : a
        );
        setAccounts(updatedAccounts);
      }

      setNewTrade({ ...newTrade, pnl: 0, notes: '' });
      setShowAddTrade(false);
    };

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-white">Diário de Trades</h1>
          <div className="flex gap-3">
            <button onClick={() => setShowUpload(true)}
              className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl font-medium flex items-center gap-2">
              <Upload className="w-4 h-4" /> Upload CSV
            </button>
            <button onClick={() => setShowAddTrade(true)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center gap-2">
              <Plus className="w-4 h-4" /> Novo Trade
            </button>
          </div>
        </div>

        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">Calendário (últimos 28 dias)</h3>
          <div className="grid grid-cols-7 gap-2 mb-4">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(day => (
              <div key={day} className="text-center text-slate-500 text-xs font-medium py-1">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 28 }, (_, i) => {
              const date = new Date();
              date.setDate(date.getDate() - 27 + i);
              const dateStr = date.toISOString().split('T')[0];
              const dayLogs = dailyLog.filter(d => d.date === dateStr);
              const dayPnl = dayLogs.reduce((sum, d) => sum + d.pnl, 0);
              const isValid = dayPnl >= YLOS_RULES.minDayProfit;
              
              return (
                <div key={i} className={`aspect-square rounded-lg flex flex-col items-center justify-center text-xs transition-all ${
                  dayLogs.length > 0
                    ? isValid ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' 
                    : dayPnl > 0 ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30'
                    : 'bg-red-500/20 text-red-400 border border-red-500/30'
                    : 'bg-slate-800/50 text-slate-600'
                }`} title={`${dateStr}: $${dayPnl.toFixed(2)}`}>
                  <span className="text-[10px] opacity-70">{date.getDate()}</span>
                  {dayLogs.length > 0 && <span className="font-bold">${dayPnl.toFixed(0)}</span>}
                </div>
              );
            })}
          </div>
          <div className="flex gap-4 mt-4 text-xs">
            <div className="flex items-center gap-2"><div className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500/50"></div><span className="text-slate-400">Válido (≥$50)</span></div>
            <div className="flex items-center gap-2"><div className="w-3 h-3 rounded bg-yellow-500/30 border border-yellow-500/50"></div><span className="text-slate-400">Lucro {'<'}$50</span></div>
            <div className="flex items-center gap-2"><div className="w-3 h-3 rounded bg-red-500/30 border border-red-500/50"></div><span className="text-slate-400">Prejuízo</span></div>
          </div>
        </div>

        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">Histórico de Trades ({trades.length})</h3>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full">
              <thead className="sticky top-0 bg-slate-800">
                <tr className="text-slate-400 text-sm border-b border-slate-700">
                  <th className="text-left py-3 px-4">Data</th>
                  <th className="text-left py-3 px-4">Conta</th>
                  <th className="text-left py-3 px-4">Ativo</th>
                  <th className="text-right py-3 px-4">Contratos</th>
                  <th className="text-right py-3 px-4">P&L</th>
                  <th className="text-center py-3 px-4">Válido</th>
                </tr>
              </thead>
              <tbody>
                {trades.slice().reverse().slice(0, 50).map((trade, i) => {
                  const account = accounts.find(a => a.id === trade.accountId);
                  return (
                    <tr key={i} className="border-b border-slate-800 hover:bg-slate-800/50">
                      <td className="py-3 px-4 text-slate-300">{trade.date}</td>
                      <td className="py-3 px-4 text-slate-300">{account?.name || 'N/A'}</td>
                      <td className="py-3 px-4 text-slate-300">{trade.symbol || trade.ativo}</td>
                      <td className="py-3 px-4 text-right text-slate-300">{trade.contracts}</td>
                      <td className={`py-3 px-4 text-right font-medium ${trade.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>${trade.pnl.toFixed(2)}</td>
                      <td className="py-3 px-4 text-center">
                        {trade.pnl >= YLOS_RULES.minDayProfit ? <Check className="w-4 h-4 text-emerald-400 mx-auto" /> :
                         trade.pnl > 0 ? <span className="text-yellow-400 text-xs">{'<'}$50</span> :
                         <X className="w-4 h-4 text-red-400 mx-auto" />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {trades.length === 0 && <div className="text-center text-slate-500 py-8">Nenhum trade. Use "Upload CSV" para importar.</div>}
          </div>
        </div>

        {showAddTrade && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-slate-700">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">Novo Trade Manual</h3>
                <button onClick={() => setShowAddTrade(false)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Data</label>
                    <input type="date" value={newTrade.date} onChange={e => setNewTrade({...newTrade, date: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white" />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Conta</label>
                    <select value={newTrade.accountId} onChange={e => setNewTrade({...newTrade, accountId: parseInt(e.target.value)})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white">
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Ativo</label>
                    <input type="text" value={newTrade.symbol} onChange={e => setNewTrade({...newTrade, symbol: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white" />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Contratos</label>
                    <input type="number" value={newTrade.contracts} onChange={e => setNewTrade({...newTrade, contracts: parseInt(e.target.value) || 0})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white" />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">P&L ($)</label>
                    <input type="number" step="0.01" value={newTrade.pnl} onChange={e => setNewTrade({...newTrade, pnl: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white" />
                  </div>
                </div>
              </div>
              <div className="mt-4 p-3 bg-slate-900 rounded-xl text-sm">
                <div className="flex justify-between"><span className="text-slate-400">Dia válido?</span>
                  <span className={newTrade.pnl >= YLOS_RULES.minDayProfit ? 'text-emerald-400' : 'text-yellow-400'}>
                    {newTrade.pnl >= YLOS_RULES.minDayProfit ? 'Sim ✓' : `Não (< $${YLOS_RULES.minDayProfit})`}
                  </span>
                </div>
              </div>
              <button onClick={addTrade} className="w-full mt-6 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium">Salvar Trade</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================
  // TAB: FINANCEIRO (Saques + Despesas)
  // ============================================
  const WithdrawalsTab = () => {
    const [showAddWithdraw, setShowAddWithdraw] = useState(false);
    const [editingWithdraw, setEditingWithdraw] = useState(null);
    const [showAddExpense, setShowAddExpense] = useState(false);
    const [newWithdraw, setNewWithdraw] = useState({
      accountId: accounts[0]?.id || 1,
      grossAmount: 0,
      taxaYlos: 0,
      imposto: 0
    });
    const [newExpense, setNewExpense] = useState({
      description: '',
      amount: 0,
      category: 'conta'
    });

    const netAmount = newWithdraw.grossAmount - newWithdraw.taxaYlos - newWithdraw.imposto;

    const processWithdraw = () => {
      if (newWithdraw.grossAmount <= 0) return;
      
      const account = accounts.find(a => a.id === newWithdraw.accountId);
      if (!account) return;

      const withdrawal = {
        id: Date.now(),
        date: new Date().toISOString().split('T')[0],
        accountId: newWithdraw.accountId,
        accountName: account.name,
        grossAmount: newWithdraw.grossAmount,
        taxaYlos: newWithdraw.taxaYlos,
        imposto: newWithdraw.imposto,
        netAmount: netAmount,
        status: 'completed'
      };

      const updatedWithdrawals = [...withdrawals, withdrawal];
      setWithdrawals(updatedWithdrawals);

      const updatedAccounts = accounts.map(a => {
        if (a.id === newWithdraw.accountId) {
          const newPnl = a.pnl - newWithdraw.grossAmount;
          return {
            ...a,
            pnl: newPnl,
            cushionCurrent: Math.max(0, Math.min(newPnl, a.cushionTarget)),
            balance: a.startBalance + newPnl,
            totalWithdrawn: a.totalWithdrawn + newWithdraw.grossAmount,
            withdrawCount: a.withdrawCount + 1,
            lastWithdrawDate: withdrawal.date
          };
        }
        return a;
      });
      setAccounts(updatedAccounts);

      setNewWithdraw({ accountId: accounts[0]?.id || 1, grossAmount: 0, taxaYlos: 0, imposto: 0 });
      setShowAddWithdraw(false);
    };

    const updateWithdraw = () => {
      if (!editingWithdraw) return;

      const oldWithdraw = withdrawals.find(w => w.id === editingWithdraw.id);
      if (!oldWithdraw) return;

      const newNetAmount = editingWithdraw.grossAmount - editingWithdraw.taxaYlos - editingWithdraw.imposto;

      const updatedWithdrawals = withdrawals.map(w => 
        w.id === editingWithdraw.id 
          ? { ...editingWithdraw, netAmount: newNetAmount }
          : w
      );
      setWithdrawals(updatedWithdrawals);

      const diff = editingWithdraw.grossAmount - oldWithdraw.grossAmount;
      if (diff !== 0) {
        const updatedAccounts = accounts.map(a => {
          if (a.id === editingWithdraw.accountId) {
            const newPnl = a.pnl - diff;
            return {
              ...a,
              pnl: newPnl,
              cushionCurrent: Math.max(0, Math.min(newPnl, a.cushionTarget)),
              balance: a.startBalance + newPnl,
              totalWithdrawn: a.totalWithdrawn + diff
            };
          }
          return a;
        });
        setAccounts(updatedAccounts);
      }

      setEditingWithdraw(null);
    };

    const deleteWithdraw = (withdrawId) => {
      const withdraw = withdrawals.find(w => w.id === withdrawId);
      if (!withdraw) return;

      const updatedWithdrawals = withdrawals.filter(w => w.id !== withdrawId);
      setWithdrawals(updatedWithdrawals);

      const updatedAccounts = accounts.map(a => {
        if (a.id === withdraw.accountId) {
          const newPnl = a.pnl + withdraw.grossAmount;
          return {
            ...a,
            pnl: newPnl,
            cushionCurrent: Math.max(0, Math.min(newPnl, a.cushionTarget)),
            balance: a.startBalance + newPnl,
            totalWithdrawn: Math.max(0, a.totalWithdrawn - withdraw.grossAmount),
            withdrawCount: Math.max(0, a.withdrawCount - 1)
          };
        }
        return a;
      });
      setAccounts(updatedAccounts);
    };

    // Funções de despesas
    const addExpense = () => {
      if (!newExpense.description.trim() || newExpense.amount <= 0) return;
      
      const expense = {
        id: Date.now(),
        description: newExpense.description,
        amount: newExpense.amount,
        category: newExpense.category
      };
      
      setExpenses([...expenses, expense]);
      setNewExpense({ description: '', amount: 0, category: 'conta' });
      setShowAddExpense(false);
    };

    const deleteExpense = (expenseId) => {
      setExpenses(expenses.filter(e => e.id !== expenseId));
    };

    const getAccountTotals = (accountId) => {
      const accountWithdrawals = withdrawals.filter(w => w.accountId === accountId);
      return {
        count: accountWithdrawals.length,
        gross: accountWithdrawals.reduce((s, w) => s + w.grossAmount, 0),
        taxas: accountWithdrawals.reduce((s, w) => s + (w.taxaYlos || w.fee || 0), 0),
        impostos: accountWithdrawals.reduce((s, w) => s + (w.imposto || 0), 0),
        net: accountWithdrawals.reduce((s, w) => s + w.netAmount, 0)
      };
    };

    const chartData = withdrawals
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .reduce((acc, w) => {
        const lastTotal = acc.length > 0 ? acc[acc.length - 1].total : 0;
        acc.push({
          date: w.date,
          valor: w.netAmount,
          total: lastTotal + w.netAmount
        });
        return acc;
      }, []);

    // Totais
    const totalGross = withdrawals.reduce((s, w) => s + w.grossAmount, 0);
    const totalTaxas = withdrawals.reduce((s, w) => s + (w.taxaYlos || w.fee || 0), 0);
    const totalImpostos = withdrawals.reduce((s, w) => s + (w.imposto || 0), 0);
    const totalNet = withdrawals.reduce((s, w) => s + w.netAmount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const lucroReal = totalNet - totalExpenses;

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-white">Controle Financeiro</h1>
          <button 
            onClick={() => setShowAddWithdraw(true)}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center gap-2 transition-all shadow-lg shadow-emerald-500/30"
          >
            <Plus className="w-4 h-4" /> Registrar Saque
          </button>
        </div>

        {/* Cards de Totais */}
        <div className="grid grid-cols-5 gap-4">
          <div className="bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 rounded-2xl p-5 border border-emerald-500/30">
            <div className="text-emerald-400 text-sm font-medium mb-1">Lucro Real</div>
            <div className={`text-2xl font-bold ${lucroReal >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>${lucroReal.toLocaleString('en-US', {minimumFractionDigits: 2})}</div>
            <div className="text-emerald-400/60 text-xs mt-1">Saques - Despesas</div>
          </div>
          <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-5 border border-slate-700/50">
            <div className="text-slate-400 text-sm font-medium mb-1">Total Líquido</div>
            <div className="text-xl font-bold text-white">${totalNet.toLocaleString('en-US', {minimumFractionDigits: 2})}</div>
            <div className="text-slate-500 text-xs mt-1">{withdrawals.length} saques</div>
          </div>
          <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-5 border border-slate-700/50">
            <div className="text-slate-400 text-sm font-medium mb-1">Total Bruto</div>
            <div className="text-xl font-bold text-white">${totalGross.toLocaleString('en-US', {minimumFractionDigits: 2})}</div>
          </div>
          <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-5 border border-slate-700/50">
            <div className="text-slate-400 text-sm font-medium mb-1">Taxas + Impostos</div>
            <div className="text-xl font-bold text-red-400">${(totalTaxas + totalImpostos).toLocaleString('en-US', {minimumFractionDigits: 2})}</div>
          </div>
          <div className="bg-gradient-to-br from-orange-500/10 to-orange-600/5 rounded-2xl p-5 border border-orange-500/30">
            <div className="text-orange-400 text-sm font-medium mb-1">Despesas</div>
            <div className="text-xl font-bold text-orange-400">${totalExpenses.toLocaleString('en-US', {minimumFractionDigits: 2})}</div>
            <div className="text-orange-400/60 text-xs mt-1">{expenses.length} itens</div>
          </div>
        </div>

        {/* Gráfico de Evolução */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">📈 Evolução do Capital Sacado</h3>
          {chartData.length > 0 ? (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <defs>
                    <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => `$${v}`} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #10b981', borderRadius: '12px' }}
                    formatter={(value) => [`$${value.toFixed(2)}`, '']}
                    labelFormatter={(label) => `Data: ${label}`}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="total" 
                    stroke="#10b981" 
                    strokeWidth={3}
                    dot={{ fill: '#10b981', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, fill: '#10b981' }}
                    name="Total Acumulado"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center text-slate-500">
              <div className="text-center">
                <Wallet className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>Nenhum saque registrado ainda</p>
              </div>
            </div>
          )}
        </div>

        {/* Despesas */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-orange-500/30">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold text-white">💸 Despesas</h3>
            <button 
              onClick={() => setShowAddExpense(true)}
              className="px-3 py-1.5 bg-orange-500/20 hover:bg-orange-500/30 text-orange-400 rounded-lg text-sm font-medium flex items-center gap-1 border border-orange-500/30"
            >
              <Plus className="w-4 h-4" /> Adicionar
            </button>
          </div>
          
          {expenses.length > 0 ? (
            <div className="space-y-2">
              {expenses.map((expense) => (
                <div key={expense.id} className="flex items-center justify-between bg-slate-800/50 rounded-xl p-3 border border-slate-700/50">
                  <div className="flex items-center gap-3">
                    <span className={`px-2 py-1 rounded text-xs font-medium ${
                      expense.category === 'conta' ? 'bg-blue-500/20 text-blue-400' :
                      expense.category === 'replicador' ? 'bg-purple-500/20 text-purple-400' :
                      'bg-slate-700 text-slate-400'
                    }`}>
                      {expense.category === 'conta' ? 'Conta' : expense.category === 'replicador' ? 'Replicador' : 'Outro'}
                    </span>
                    <span className="text-white">{expense.description}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-orange-400 font-bold">-${expense.amount.toFixed(2)}</span>
                    <button 
                      onClick={() => deleteExpense(expense.id)}
                      className="p-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center text-slate-500 py-4">
              <p>Nenhuma despesa registrada.</p>
            </div>
          )}
        </div>

        {/* Split de Lucros Ylos */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">📊 Split de Lucros Ylos</h3>
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-slate-800 rounded-xl p-4 text-center">
              <div className="text-slate-400 text-sm mb-1">Até $15.000</div>
              <div className="text-2xl font-bold text-emerald-400">100%</div>
              <div className="text-slate-500 text-xs mt-1">Taxa: 0%</div>
            </div>
            <div className="bg-slate-800 rounded-xl p-4 text-center">
              <div className="text-slate-400 text-sm mb-1">$15.001 - $30.000</div>
              <div className="text-2xl font-bold text-emerald-400">90%</div>
              <div className="text-slate-500 text-xs mt-1">Taxa: 10%</div>
            </div>
            <div className="bg-slate-800 rounded-xl p-4 text-center">
              <div className="text-slate-400 text-sm mb-1">Acima de $30.000</div>
              <div className="text-2xl font-bold text-emerald-400">80%</div>
              <div className="text-slate-500 text-xs mt-1">Taxa: 20%</div>
            </div>
          </div>
        </div>

        {/* Histórico de Saques */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">📋 Histórico de Saques</h3>
          {withdrawals.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="text-slate-400 text-sm border-b border-slate-700">
                    <th className="text-left py-3 px-4">Data</th>
                    <th className="text-left py-3 px-4">Conta</th>
                    <th className="text-right py-3 px-4">Bruto</th>
                    <th className="text-right py-3 px-4">Taxa Ylos</th>
                    <th className="text-right py-3 px-4">Imposto</th>
                    <th className="text-right py-3 px-4">Líquido</th>
                    <th className="text-center py-3 px-4">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {withdrawals.slice().reverse().map((w, i) => (
                    <tr key={w.id || i} className="border-b border-slate-800 hover:bg-slate-800/50">
                      <td className="py-3 px-4 text-slate-300">{w.date}</td>
                      <td className="py-3 px-4 text-white">{w.accountName}</td>
                      <td className="py-3 px-4 text-right text-white">${w.grossAmount.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right text-red-400">-${(w.taxaYlos || w.fee || 0).toFixed(2)}</td>
                      <td className="py-3 px-4 text-right text-orange-400">-${(w.imposto || 0).toFixed(2)}</td>
                      <td className="py-3 px-4 text-right text-emerald-400 font-bold">${w.netAmount.toFixed(2)}</td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button 
                            onClick={() => setEditingWithdraw({...w, taxaYlos: w.taxaYlos || w.fee || 0, imposto: w.imposto || 0})}
                            className="p-1.5 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 rounded-lg transition-all"
                            title="Editar"
                          >
                            <Settings className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => deleteWithdraw(w.id)}
                            className="p-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg transition-all"
                            title="Excluir"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center text-slate-500 py-8">
              <p>Nenhum saque registrado ainda.</p>
              <p className="text-sm mt-1">Clique em "Registrar Saque" para adicionar.</p>
            </div>
          )}
        </div>

        {/* Por Conta (movido para baixo) */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4">💰 Saques por Conta</h3>
          <div className="grid grid-cols-3 gap-4">
            {accounts.filter(a => a.status === 'funded' || a.status === 'challenge').map(account => {
              const totals = getAccountTotals(account.id);
              return (
                <div key={account.id} className={`rounded-xl p-4 border ${totals.count > 0 ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-slate-800/50 border-slate-700/50'}`}>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-white font-medium text-sm">{account.name}</span>
                    <span className="text-xs text-slate-500">{totals.count} saques</span>
                  </div>
                  {totals.count > 0 ? (
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Bruto:</span>
                        <span className="text-white">${totals.gross.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Taxas:</span>
                        <span className="text-red-400">-${totals.taxas.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Impostos:</span>
                        <span className="text-orange-400">-${totals.impostos.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-700">
                        <span className="text-emerald-400 font-medium">Líquido:</span>
                        <span className="text-emerald-400 font-bold">${totals.net.toFixed(2)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-500 text-xs">Nenhum saque</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Modal Adicionar Despesa */}
        {showAddExpense && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-orange-500/50">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">💸 Nova Despesa</h3>
                <button onClick={() => setShowAddExpense(false)} className="text-slate-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Descrição</label>
                  <input 
                    type="text" 
                    value={newExpense.description}
                    onChange={e => setNewExpense({...newExpense, description: e.target.value})}
                    placeholder="Ex: Assinatura Replicador"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Valor ($)</label>
                    <input 
                      type="number" 
                      step="0.01" 
                      value={newExpense.amount || ''}
                      onChange={e => setNewExpense({...newExpense, amount: parseFloat(e.target.value) || 0})}
                      placeholder="0.00"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Categoria</label>
                    <select 
                      value={newExpense.category}
                      onChange={e => setNewExpense({...newExpense, category: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    >
                      <option value="conta">Conta</option>
                      <option value="replicador">Replicador</option>
                      <option value="outro">Outro</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button 
                  onClick={() => setShowAddExpense(false)}
                  className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
                >
                  Cancelar
                </button>
                <button 
                  onClick={addExpense}
                  disabled={!newExpense.description.trim() || newExpense.amount <= 0}
                  className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-xl font-medium"
                >
                  Adicionar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Registrar Saque */}
        {showAddWithdraw && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-slate-700">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">💰 Registrar Saque</h3>
                <button onClick={() => setShowAddWithdraw(false)} className="text-slate-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Conta</label>
                  <select 
                    value={newWithdraw.accountId}
                    onChange={e => setNewWithdraw({...newWithdraw, accountId: parseInt(e.target.value)})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  >
                    {accounts.filter(a => a.status === 'funded').map(acc => (
                      <option key={acc.id} value={acc.id}>{acc.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Valor Bruto ($)</label>
                  <input 
                    type="number" 
                    step="0.01" 
                    value={newWithdraw.grossAmount || ''}
                    onChange={e => setNewWithdraw({...newWithdraw, grossAmount: parseFloat(e.target.value) || 0})}
                    placeholder="0.00"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Taxa Ylos ($)</label>
                    <input 
                      type="number" 
                      step="0.01" 
                      value={newWithdraw.taxaYlos || ''}
                      onChange={e => setNewWithdraw({...newWithdraw, taxaYlos: parseFloat(e.target.value) || 0})}
                      placeholder="0.00"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Imposto ($)</label>
                    <input 
                      type="number" 
                      step="0.01" 
                      value={newWithdraw.imposto || ''}
                      onChange={e => setNewWithdraw({...newWithdraw, imposto: parseFloat(e.target.value) || 0})}
                      placeholder="0.00"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    />
                  </div>
                </div>

                <div className="bg-slate-900 rounded-xl p-4 border border-slate-700">
                  <div className="text-slate-400 text-sm mb-2">Resumo:</div>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Bruto:</span>
                      <span className="text-white">${newWithdraw.grossAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Taxa Ylos:</span>
                      <span className="text-red-400">-${newWithdraw.taxaYlos.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Imposto:</span>
                      <span className="text-orange-400">-${newWithdraw.imposto.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-700">
                      <span className="text-white font-medium">Líquido:</span>
                      <span className={`font-bold ${netAmount >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        ${netAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button 
                  onClick={() => setShowAddWithdraw(false)}
                  className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
                >
                  Cancelar
                </button>
                <button 
                  onClick={processWithdraw}
                  disabled={newWithdraw.grossAmount <= 0}
                  className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-xl font-medium"
                >
                  Registrar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Editar Saque */}
        {editingWithdraw && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-blue-500/50">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-white">✏️ Editar Saque</h3>
                <button onClick={() => setEditingWithdraw(null)} className="text-slate-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="bg-slate-900 rounded-xl p-3 border border-slate-700">
                  <div className="text-slate-400 text-xs">Conta</div>
                  <div className="text-white font-medium">{editingWithdraw.accountName}</div>
                  <div className="text-slate-500 text-xs mt-1">Data: {editingWithdraw.date}</div>
                </div>

                <div>
                  <label className="text-slate-400 text-sm mb-1 block">Valor Bruto ($)</label>
                  <input 
                    type="number" 
                    step="0.01" 
                    value={editingWithdraw.grossAmount || ''}
                    onChange={e => setEditingWithdraw({...editingWithdraw, grossAmount: parseFloat(e.target.value) || 0})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Taxa Ylos ($)</label>
                    <input 
                      type="number" 
                      step="0.01" 
                      value={editingWithdraw.taxaYlos || ''}
                      onChange={e => setEditingWithdraw({...editingWithdraw, taxaYlos: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 text-sm mb-1 block">Imposto ($)</label>
                    <input 
                      type="number" 
                      step="0.01" 
                      value={editingWithdraw.imposto || ''}
                      onChange={e => setEditingWithdraw({...editingWithdraw, imposto: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white"
                    />
                  </div>
                </div>

                <div className="bg-slate-900 rounded-xl p-4 border border-slate-700">
                  <div className="text-slate-400 text-sm mb-2">Resumo:</div>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Bruto:</span>
                      <span className="text-white">${(editingWithdraw.grossAmount || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Taxa Ylos:</span>
                      <span className="text-red-400">-${(editingWithdraw.taxaYlos || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Imposto:</span>
                      <span className="text-orange-400">-${(editingWithdraw.imposto || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-700">
                      <span className="text-white font-medium">Líquido:</span>
                      <span className="text-emerald-400 font-bold">
                        ${((editingWithdraw.grossAmount || 0) - (editingWithdraw.taxaYlos || 0) - (editingWithdraw.imposto || 0)).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button 
                  onClick={() => setEditingWithdraw(null)}
                  className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
                >
                  Cancelar
                </button>
                <button 
                  onClick={updateWithdraw}
                  className="flex-1 py-3 bg-blue-500 hover:bg-blue-600 text-white rounded-xl font-medium"
                >
                  Salvar Alterações
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================
  // TAB: REGRAS
  // ============================================
  const RulesTab = () => (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-white">Regras Ylos Trading</h1>
      
      {/* Caixa de Explicação da Estratégia */}
      <div className="bg-gradient-to-br from-emerald-500/10 to-blue-500/10 rounded-2xl p-6 border border-emerald-500/30">
        <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
          <TrendingUp className="w-6 h-6 text-emerald-400" />
          🚀 A Estratégia de Replicação: Seu Caminho para Consistência
        </h3>
        
        <div className="space-y-4 text-slate-300">
          <p className="text-lg">
            <span className="text-emerald-400 font-semibold">E se você pudesse transformar $50 em $500?</span> Não com uma única operação arriscada, mas com <span className="text-white font-medium">consistência e inteligência</span>.
          </p>
          
          <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50">
            <p className="text-white font-medium mb-2">💡 O Conceito é Simples:</p>
            <p>Em vez de arriscar tudo tentando fazer $500 em uma conta só, você faz <span className="text-emerald-400 font-semibold">$50 por dia</span> e replica para <span className="text-emerald-400 font-semibold">10 contas</span>. Resultado? Os mesmos $500, mas com <span className="text-yellow-400">10x menos pressão</span> e <span className="text-yellow-400">risco drasticamente reduzido</span>.</p>
          </div>

          <div className="grid grid-cols-3 gap-4 my-4">
            <div className="bg-slate-800/50 rounded-xl p-4 text-center border border-slate-700/50">
              <div className="text-3xl font-bold text-emerald-400">$50</div>
              <div className="text-slate-400 text-sm">Meta diária/conta</div>
            </div>
            <div className="bg-slate-800/50 rounded-xl p-4 text-center border border-slate-700/50">
              <div className="text-3xl font-bold text-blue-400">10x</div>
              <div className="text-slate-400 text-sm">Contas replicadas</div>
            </div>
            <div className="bg-slate-800/50 rounded-xl p-4 text-center border border-slate-700/50">
              <div className="text-3xl font-bold text-yellow-400">$500</div>
              <div className="text-slate-400 text-sm">Lucro diário total</div>
            </div>
          </div>

          <p>
            <span className="text-white font-medium">🎯 Por que isso funciona?</span> Porque é <span className="text-emerald-400">muito mais fácil</span> fazer $50 consistentes do que $500. Você opera com calma, sem a ansiedade de "precisar" de um grande dia. Errou? O impacto é pequeno. Acertou? Multiplica em todas as contas.
          </p>

          <p>
            <span className="text-white font-medium">📊 Este app foi criado para:</span> Gerenciar suas múltiplas contas, acompanhar o colchão de segurança, monitorar as regras de consistência e ter visão clara do seu <span className="text-emerald-400 font-semibold">lucro real</span> após taxas, impostos e despesas.
          </p>

          <div className="bg-emerald-500/10 rounded-xl p-4 border border-emerald-500/30 mt-4">
            <p className="text-emerald-400 font-medium text-center">
              "Não é sobre ganhar muito de uma vez. É sobre ganhar pouco, muitas vezes, com segurança." 🏆
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2"><Check className="w-5 h-5 text-emerald-400" />Pré-requisitos Saque</h3>
          <div className="space-y-3">
            {[
              { label: 'Conta Funded', value: 'Obrigatório' },
              { label: 'Dias operados', value: '≥ 10 dias' },
              { label: 'Winning days', value: '≥ 7 dias' },
              { label: 'Lucro mínimo/dia', value: '$50' },
              { label: 'Colchão', value: '100%' },
            ].map((item, i) => (
              <div key={i} className="flex justify-between py-2 border-b border-slate-700">
                <span className="text-slate-400">{item.label}</span>
                <span className="text-white">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2"><Wallet className="w-5 h-5 text-blue-400" />Limites Saque</h3>
          <div className="space-y-3">
            {[
              { label: '1º ao 4º saque', value: 'Máx 50%' },
              { label: '5º+ saque', value: '100%' },
              { label: 'Colchão', value: 'Nunca saca' },
              { label: 'Prazo máximo', value: '60 dias' },
            ].map((item, i) => (
              <div key={i} className="flex justify-between py-2 border-b border-slate-700">
                <span className="text-slate-400">{item.label}</span>
                <span className="text-white">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50 col-span-2">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-yellow-400" />Regras de Consistência</h3>
          <div className="grid grid-cols-2 gap-4">
            {[
              { rule: 'Regra 40%', desc: 'Melhor dia ≤ 40% do total', icon: '📊' },
              { rule: 'Mediana', desc: 'Maior stop ≤ 5x média', icon: '📉' },
              { rule: 'Preço Médio', desc: 'Máx 3 aumentos', icon: '📈' },
              { rule: 'All-In', desc: 'Sem aumento exponencial', icon: '🎰' },
              { rule: 'Hedging', desc: 'Proibido (PERDE CONTA)', icon: '🚫' },
              { rule: 'Notícias', desc: 'Proibido operar', icon: '📰' },
            ].map((item, i) => (
              <div key={i} className="bg-slate-800 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-1"><span>{item.icon}</span><span className="text-white font-medium">{item.rule}</span></div>
                <p className="text-slate-400 text-sm">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  // ============================================
  // TAB: CALCULADORA
  // ============================================
  const CalculatorTab = () => {
    const [calc, setCalc] = useState({ dailyTarget: 100, daysPerMonth: 20, accounts: 3, accountCost: 66.75, replicatorCost: 25 });
    const monthlyGross = calc.dailyTarget * calc.daysPerMonth * calc.accounts;
    const initialInvestment = (calc.accounts - 1) * calc.accountCost + calc.replicatorCost;
    const monthlyNet = monthlyGross - calc.replicatorCost;

    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold text-white">Calculadora</h1>
        <div className="grid grid-cols-2 gap-6">
          <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
            <h3 className="text-lg font-semibold text-white mb-4">Parâmetros</h3>
            <div className="space-y-4">
              {[
                { label: 'Meta/conta ($)', key: 'dailyTarget' },
                { label: 'Dias/mês', key: 'daysPerMonth' },
                { label: 'Nº contas', key: 'accounts' },
                { label: 'Custo/conta ($)', key: 'accountCost' },
                { label: 'Replicador ($)', key: 'replicatorCost' },
              ].map(input => (
                <div key={input.key}>
                  <label className="text-slate-400 text-sm mb-1 block">{input.label}</label>
                  <input type="number" value={calc[input.key]} onChange={e => setCalc({...calc, [input.key]: parseFloat(e.target.value) || 0})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white" />
                </div>
              ))}
            </div>
          </div>
          <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-slate-700/50">
            <h3 className="text-lg font-semibold text-white mb-4">Projeções</h3>
            <div className="space-y-4">
              {[
                { label: 'Bruto/Mês', value: `$${monthlyGross.toLocaleString()}`, color: 'text-emerald-400' },
                { label: 'Investimento', value: `$${initialInvestment.toFixed(2)}` },
                { label: 'Líquido/Mês', value: `$${monthlyNet.toLocaleString()}`, color: 'text-emerald-400' },
                { label: 'ROI Anual', value: `${((monthlyNet * 12 / initialInvestment) * 100).toFixed(0)}%`, color: 'text-emerald-400' },
              ].map((r, i) => (
                <div key={i} className="flex justify-between py-3 border-b border-slate-700">
                  <span className="text-slate-400">{r.label}</span>
                  <span className={`text-xl font-bold ${r.color || 'text-white'}`}>{r.value}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 p-4 bg-emerald-500/10 rounded-xl border border-emerald-500/30">
              <div className="text-emerald-400 text-sm mb-1">12 meses</div>
              <div className="text-3xl font-bold text-white">${(monthlyNet * 12).toLocaleString()}</div>
            </div>
          </div>
        </div>

        {/* Seção de Reset */}
        <div className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 rounded-2xl p-6 border border-red-500/30">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
            <Settings className="w-5 h-5 text-red-400" />
            Gerenciar Dados
          </h3>
          <p className="text-slate-400 text-sm mb-2">
            Use esta opção para resetar contas, trades e operações.
          </p>
          <p className="text-emerald-400 text-sm mb-4">
            ✓ Saques e Despesas (aba Financeiro) são preservados.
          </p>
          <button 
            onClick={resetAllData}
            className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/50 rounded-xl font-medium transition-all"
          >
            🗑️ Resetar Dados (exceto Financeiro)
          </button>
        </div>
      </div>
    );
  };

  // ============================================
  // MODAL: UPLOAD
  // ============================================
  const UploadModal = () => (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-3xl border border-slate-700 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-xl font-bold text-white flex items-center gap-2">
            <Upload className="w-5 h-5 text-blue-400" />
            Upload Relatório BlackArrow
          </h3>
          <button onClick={() => { setShowUpload(false); setUploadResult(null); }} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!uploadResult ? (
          <div className="space-y-4">
            <div 
              className="border-2 border-dashed border-slate-600 rounded-xl p-8 text-center cursor-pointer hover:border-blue-500 transition-all"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-12 h-12 text-slate-500 mx-auto mb-4" />
              <p className="text-white mb-2">Clique para selecionar ou arraste o arquivo</p>
              <p className="text-slate-400 text-sm">CSV exportado da aba <strong>"Operações"</strong> no BlackArrow</p>
            </div>
            <input 
              ref={fileInputRef}
              type="file" 
              accept=".csv,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 text-sm">
              <p className="text-blue-400 font-medium mb-2">💡 Como exportar:</p>
              <ol className="text-slate-300 space-y-1 list-decimal list-inside">
                <li>No BlackArrow, vá na aba <strong>"Operações"</strong></li>
                <li>Selecione o período desejado</li>
                <li>Clique em <strong>"Exportar"</strong></li>
                <li>Faça upload do arquivo CSV aqui</li>
              </ol>
            </div>
          </div>
        ) : uploadResult.error ? (
          <div className="space-y-4">
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-red-400">
              <AlertCircle className="w-5 h-5 inline mr-2" />
              {uploadResult.error}
            </div>
            <button 
              onClick={() => setUploadResult(null)}
              className="w-full py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
            >
              Tentar Novamente
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Metadados */}
            {uploadResult.metadata && (
              <div className="bg-slate-900 rounded-xl p-4">
                <div className="flex items-center gap-4 text-sm">
                  <div><span className="text-slate-400">Conta:</span> <span className="text-white">{uploadResult.metadata.conta}</span></div>
                  <div><span className="text-slate-400">Data:</span> <span className="text-white">{uploadResult.metadata.data}</span></div>
                </div>
              </div>
            )}

            {/* Resumo */}
            <div className="bg-slate-900 rounded-xl p-4">
              <h4 className="text-white font-medium mb-3">📊 Resumo do Relatório</h4>
              <div className="grid grid-cols-3 gap-4 text-sm mb-3">
                <div className="text-center">
                  <div className="text-2xl font-bold text-white">{uploadResult.summary.totalTrades}</div>
                  <div className="text-slate-400">Trades</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-white">{uploadResult.summary.totalContratos}</div>
                  <div className="text-slate-400">Contratos</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-white">{uploadResult.summary.winRate}%</div>
                  <div className="text-slate-400">Win Rate</div>
                </div>
              </div>
              <div className="border-t border-slate-700 pt-3 space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-400">P&L Bruto:</span>
                  <span className="text-white">${uploadResult.summary.totalPnLBruto?.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-400">Comissões ({uploadResult.summary.totalContratos} × $1.30):</span>
                  <span className="text-red-400">-${uploadResult.summary.totalComissoes?.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-700">
                  <span className="text-white">P&L Líquido:</span>
                  <span className={uploadResult.summary.totalPnL >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    ${uploadResult.summary.totalPnL?.toFixed(2)}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 mt-3 pt-3 border-t border-slate-700">
                <div className="text-center">
                  <div className={`text-xl font-bold ${uploadResult.summary.tradingDays >= 10 ? 'text-emerald-400' : 'text-yellow-400'}`}>
                    {uploadResult.summary.tradingDays}/10
                  </div>
                  <div className="text-slate-400 text-xs">Dias Operados</div>
                </div>
                <div className="text-center">
                  <div className={`text-xl font-bold ${uploadResult.summary.winningDays >= 7 ? 'text-emerald-400' : 'text-yellow-400'}`}>
                    {uploadResult.summary.winningDays}/7
                  </div>
                  <div className="text-slate-400 text-xs">Winning Days</div>
                </div>
              </div>
            </div>

            {/* Lista de Trades */}
            <div className="bg-slate-900 rounded-xl p-4">
              <h4 className="text-white font-medium mb-3">📋 Trades Importados</h4>
              <div className="max-h-40 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="text-left py-1">Hora</th>
                      <th className="text-left py-1">Ativo</th>
                      <th className="text-center py-1">Lado</th>
                      <th className="text-right py-1">Qtd</th>
                      <th className="text-right py-1">P&L</th>
                      <th className="text-center py-1">Médio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {uploadResult.trades.map((trade, i) => (
                      <tr key={i} className="border-t border-slate-800">
                        <td className="py-1 text-slate-300">{trade.time}</td>
                        <td className="py-1 text-white">{trade.ativo}</td>
                        <td className="py-1 text-center">
                          <span className={`px-2 py-0.5 rounded text-xs ${trade.lado === 'LONG' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                            {trade.lado}
                          </span>
                        </td>
                        <td className="py-1 text-right text-slate-300">{trade.contracts}</td>
                        <td className={`py-1 text-right font-medium ${trade.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          ${trade.pnl.toFixed(2)}
                        </td>
                        <td className="py-1 text-center">
                          {trade.usouMedio && <span className="text-yellow-400">⚠️</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Verificação de Regras */}
            <div className="bg-slate-900 rounded-xl p-4">
              <h4 className="text-white font-medium mb-3">✅ Verificação de Regras</h4>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(uploadResult.summary.rules).map(([key, rule]) => (
                  <div key={key} className={`flex items-center gap-2 p-2 rounded-lg ${rule.valid ? 'bg-emerald-500/10' : 'bg-red-500/10'}`}>
                    {rule.valid ? <Check className="w-4 h-4 text-emerald-400" /> : <X className="w-4 h-4 text-red-400" />}
                    <span className={`text-sm ${rule.valid ? 'text-emerald-400' : 'text-red-400'}`}>{rule.message}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Replicar para contas */}
            <div className="bg-slate-900 rounded-xl p-4">
              <h4 className="text-white font-medium mb-3 flex items-center gap-2">
                <Copy className="w-4 h-4" />
                Replicar para outras contas?
              </h4>
              <div className="space-y-2">
                {accounts.filter(a => a.type !== 'master' && (a.status === 'funded' || a.status === 'challenge')).map(acc => (
                  <label key={acc.id} className="flex items-center gap-3 p-2 rounded-lg bg-slate-800 cursor-pointer hover:bg-slate-700">
                    <input 
                      type="checkbox"
                      checked={replicateToAccounts.includes(acc.id)}
                      onChange={e => {
                        if (e.target.checked) {
                          setReplicateToAccounts([...replicateToAccounts, acc.id]);
                        } else {
                          setReplicateToAccounts(replicateToAccounts.filter(id => id !== acc.id));
                        }
                      }}
                      className="w-4 h-4 rounded"
                    />
                    <span className="text-white">{acc.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded ${
                      acc.status === 'funded' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-yellow-500/20 text-yellow-400'
                    }`}>{acc.status.toUpperCase()}</span>
                  </label>
                ))}
                {accounts.filter(a => a.type !== 'master' && (a.status === 'funded' || a.status === 'challenge')).length === 0 && (
                  <p className="text-slate-500 text-sm">Nenhuma conta réplica (funded/challenge) disponível</p>
                )}
              </div>
            </div>

            {/* Botões */}
            <div className="flex gap-3">
              <button 
                onClick={() => { setShowUpload(false); setUploadResult(null); setReplicateToAccounts([]); }}
                className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
              >
                Cancelar
              </button>
              <button 
                onClick={importTrades}
                className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-medium flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                Importar {uploadResult.trades.length} Trades
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // ============================================
  // RENDER PRINCIPAL
  // ============================================
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-blue-500/5 rounded-full blur-3xl" />
      </div>

      <Navigation />

      <main className="ml-20 p-8 relative z-10">
        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'accounts' && <AccountsTab />}
        {activeTab === 'journal' && <JournalTab />}
        {activeTab === 'withdrawals' && <WithdrawalsTab />}
        {activeTab === 'rules' && <RulesTab />}
        {activeTab === 'calculator' && <CalculatorTab />}
      </main>

      {showUpload && <UploadModal />}
      
      {/* Modal de Confirmação de Reset */}
      {showResetConfirm && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 rounded-2xl p-6 w-full max-w-md border border-red-500/50">
            {resetStep === 1 ? (
              <>
                <div className="text-center mb-6">
                  <div className="w-16 h-16 mx-auto bg-red-500/20 rounded-full flex items-center justify-center mb-4">
                    <AlertTriangle className="w-8 h-8 text-red-400" />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">⚠️ ATENÇÃO!</h3>
                  <p className="text-slate-400 text-sm">
                    Tem certeza que deseja resetar os dados?
                  </p>
                </div>
                <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 mb-4">
                  <p className="text-red-400 text-sm font-medium">Será apagado:</p>
                  <ul className="text-red-300 text-sm mt-2 space-y-1">
                    <li>• Todos os trades</li>
                    <li>• Todas as contas (voltam ao inicial)</li>
                    <li>• Diário de operações</li>
                  </ul>
                </div>
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 mb-6">
                  <p className="text-emerald-400 text-sm font-medium">✓ Será preservado:</p>
                  <ul className="text-emerald-300 text-sm mt-2 space-y-1">
                    <li>• Histórico de Saques</li>
                    <li>• Despesas registradas</li>
                  </ul>
                </div>
                <div className="flex gap-3">
                  <button 
                    onClick={() => { setShowResetConfirm(false); setResetStep(0); }}
                    className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={() => setResetStep(2)}
                    className="flex-1 py-3 bg-red-500 hover:bg-red-600 text-white rounded-xl font-medium"
                  >
                    Continuar
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="text-center mb-6">
                  <div className="w-16 h-16 mx-auto bg-red-500/20 rounded-full flex items-center justify-center mb-4">
                    <AlertCircle className="w-8 h-8 text-red-400" />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">🔴 ÚLTIMA CONFIRMAÇÃO</h3>
                  <p className="text-slate-400 text-sm">
                    Clique em "CONFIRMAR RESET" para resetar.<br/>
                    <span className="text-emerald-400">Saques e Despesas serão mantidos.</span>
                  </p>
                </div>
                <div className="flex gap-3">
                  <button 
                    onClick={() => { setShowResetConfirm(false); setResetStep(0); }}
                    className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={executeReset}
                    className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold"
                  >
                    CONFIRMAR RESET
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
