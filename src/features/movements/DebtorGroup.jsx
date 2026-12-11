import { useRef, useState } from "react";
import { Check, ChevronRight, Download, FileText, Send } from "lucide-react";
import { money } from "../../lib/finance";
import { currentObligationAmount, isOpenObligation } from "./obligation-utils";

export function DebtorGroup({ group, isRecv, settle, notify, busy, onEdit }) {
  const [expanded, setExpanded] = useState(true),
    [sharing,setSharing]=useState(false),
    captureRef=useRef(null);
  const month = new Date().toLocaleDateString("pt-BR", {
      month: "long",
      year: "numeric",
    }),
    openItems = group.items.filter(isOpenObligation);
  const chargeText = () => `Olá, ${group.name}! Segue o resumo das despesas de ${month}:\n${openItems.map((x) => `• ${x.description} — parcela ${(x.paid_installments || 0) + 1}/${x.installments || 1}: ${money(currentObligationAmount(x))}`).join("\n")}\n\nTotal deste mês: ${money(group.monthly)}\nSaldo total pendente: ${money(group.total)}`;
  function openWhatsApp(){
    if(!group.phone)return notify("Cadastre o WhatsApp do devedor para enviar a cobrança.");
    if(!openItems.length)return notify("Não existem valores pendentes para cobrar.");
    window.open(`https://wa.me/${String(group.phone).replace(/\D/g,"")}?text=${encodeURIComponent(chargeText())}`,"_blank","noopener,noreferrer");
  }
  async function downloadCharge() {
    if(sharing)return;
    setSharing(true);
    if(!expanded){setExpanded(true);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}
    const safeName=group.key.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,"");
    try {
      const { default: html2canvas } = await import("html2canvas");
      const canvas = await html2canvas(captureRef.current, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
      });
      const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if(!blob)throw new Error("Não foi possível gerar a imagem.");
      const link = document.createElement("a");
      link.download = `cobranca-${safeName}.png`;
      link.href = URL.createObjectURL(blob);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      notify("Print da cobrança salvo no dispositivo.");
    } catch(error) {
      console.error("Falha ao gerar cobrança",error);
      notify("Não foi possível gerar o print. Tente novamente.");
    }finally{
      setSharing(false);
    }
  }
  return (
    <div className="debt-card debtor-group" data-charge-card={group.key}>
      <div className="charge-export-stage" aria-hidden="true"><div className="charge-export-card" ref={captureRef}><div className="charge-export-title"><FileText/><strong>Resumo de Débitos</strong></div><div className="charge-export-client"><b>Cliente:</b><span>{group.name}</span></div><div className="charge-export-items">{openItems.map(item=><div className="charge-export-line" key={item.id}><div><strong>{item.description}</strong><small>({item.next_due_date?new Date(item.next_due_date+"T12:00").toLocaleDateString("pt-BR"):"Sem vencimento"})</small></div><b>{money(Number(item.remaining_amount||item.installment_amount||0))}</b></div>)}</div><div className="charge-export-total"><span>VALOR TOTAL EM ABERTO</span><strong>{money(group.total)}</strong></div><small className="charge-export-date">Resumo gerado em {new Date().toLocaleDateString("pt-BR")}</small></div></div>
      <button className="group-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <div className="debt-avatar">{group.name[0]}</div>
        <div>
          <h3>{group.name}</h3>
          <span>
            {group.items.length} item(ns)
            {group.phone ? " · WhatsApp salvo" : ""}
          </span>
        </div>
        <strong>{money(group.monthly)}</strong>
        <ChevronRight className={expanded ? "rotated" : ""} />
      </button>
      {expanded && (
        <div className="debt-items">
          {group.items.map((x) => (
            <div
              className={x.status === "paid" ? "debt-line paid" : "debt-line"}
              key={x.id}
            >
              <div>
                <strong>{x.description}</strong>
                <small>
                  Parcela {Math.min((x.paid_installments || 0) + 1, x.installments || 1)}/{x.installments || 1}
                  {" · "}
                  {x.next_due_date
                    ? new Date(x.next_due_date + "T12:00").toLocaleDateString(
                        "pt-BR",
                      )
                    : "Sem vencimento"}
                </small>
              </div>
              <b>{money(currentObligationAmount(x))}</b>
              <button disabled={busy || !isOpenObligation(x)} onClick={() => settle(x)}>
                <Check />
                {x.status === "paid"
                  ? (isRecv ? "Recebido" : "Pago")
                  : isRecv
                    ? "Receber"
                    : "Pagar"}
              </button>
              <button aria-label={`Editar ${x.description}`} onClick={() => onEdit(x)}>Editar</button>
            </div>
          ))}
          <div className="group-total">
            <span>Próximas parcelas · saldo {money(group.total)}</span>
            <strong>{money(group.monthly)}</strong>
          </div>
        </div>
      )}
      <div className="card-actions group-actions">
        {isRecv && (
          <><button className="charge-print" disabled={!openItems.length||sharing} onClick={downloadCharge}><Download/>{sharing?"Gerando print…":"Baixar print"}</button><button className="whatsapp" disabled={!group.phone||!openItems.length} onClick={openWhatsApp}><Send/>Enviar WhatsApp</button></>
        )}
      </div>
    </div>
  );
}
