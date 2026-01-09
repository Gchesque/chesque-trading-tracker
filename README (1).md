# Chesque Trading Tracker 🚀

Sistema de gerenciamento para estratégia de replicação em Prop Trading (Ylos/Black Arrow).

## 📊 Sobre a Estratégia

**A ideia é simples:** Em vez de arriscar tudo tentando fazer $500 em uma conta só, você faz **$50 por dia** e replica para **10 contas**. Resultado? Os mesmos $500, mas com **10x menos pressão** e **risco drasticamente reduzido**.

## ✨ Funcionalidades

### Dashboard
- Visão geral de P&L total
- Progresso de estratégia (Fases 1-3)
- Alertas de regras de consistência
- Curva de equity
- Cards de métricas por conta

### Controle de Contas
- Adicionar/editar contas (25K a 300K)
- Status: Pending, Challenge, Funded, Suspended
- Monitoramento de colchão
- Reativar contas suspensas

### Upload de Relatórios
- Parser para formato Black Arrow (Operações)
- Replicação automática para múltiplas contas
- Cálculo de comissões ($1.30/contrato)

### Financeiro
- Registro de saques
- Controle de despesas (contas, replicadores)
- Cálculo de lucro real
- Gráfico de evolução de capital
- Split de lucros Ylos (100%/90%/80%)

### Regras
- Pré-requisitos para saque
- Regras de consistência
- Explicação da estratégia de replicação

### Calculadora
- Projeção de lucros
- ROI anual estimado

## 🛠️ Tecnologias

- React 18
- Recharts (gráficos)
- Lucide React (ícones)
- TailwindCSS

## 📦 Como Usar

Este é um componente React standalone. Pode ser usado em:
- Claude.ai Artifacts
- Projetos React/Next.js
- Vite + React

## 📋 Regras Ylos

| Regra | Valor |
|-------|-------|
| Dias operados mínimos | 10 |
| Winning days mínimos | 7 |
| Lucro mínimo/dia | $50 |
| Colchão | 100% antes de sacar |
| Regra 40% | Melhor dia ≤ 40% do total |
| Primeiros 4 saques | Máx 50% |

## 🎯 Fases da Estratégia

1. **Validação** - 3 contas
2. **Expansão** - 5 contas  
3. **Escala** - 10+ contas

## 📄 Licença

MIT

---

Desenvolvido com ❤️ para traders consistentes.
