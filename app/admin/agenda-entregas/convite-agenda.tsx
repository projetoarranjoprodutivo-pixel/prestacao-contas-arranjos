"use client";
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {recorteProporcional} from '@/lib/convite-layout';
import {chaveDataAgenda,quantidadeAgenda,type AgendaEntrega} from '@/lib/agenda-entregas';
function caixaAlta(texto: string) {
 return texto.toLocaleUpperCase('pt-BR');
}

type DadosConvite = Pick<AgendaEntrega, "municipio" | "previsao" | "horario" | "endereco" | "culturas" | "quantidade">;

export function BotaoConviteAgenda({item}: {item: DadosConvite}) {
 const [aberto, setAberto] = useState(false);
 return <>
  <button type="button" onClick={() => setAberto(true)} aria-label={`Convite de ${item.municipio}`}
   className="mt-2 inline-flex min-h-9 items-center rounded-lg border border-emerald-700 px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-50">
   Convite
  </button>
  {aberto && <ConviteAgenda item={item} fechar={() => setAberto(false)}/>}
 </>;
}

export default function ConviteAgenda({item,fechar}:{item:DadosConvite;fechar:()=>void}){
 const [fotoPersonalizada,setFotoPersonalizada]=useState('');
 const canvas=useRef<HTMLCanvasElement>(null);const [data,setData]=useState(item.previsao.split(';')[0]?.trim()||''),[horario,setHorario]=useState(item.horario||''),[endereco,setEndereco]=useState(caixaAlta(item.endereco||'')),[pronto,setPronto]=useState(false),[erro,setErro]=useState('');
 useEffect(()=>{let ativo=true;setPronto(false);setErro('');void Promise.all([import('@/data/convite-entrega-layout.json'),import('@/data/convite-culturas.json'),import('@/data/convite-logos-transparentes.json')]).then(async ([{default:layout},{default:fotos},{default:marcas}])=>{const foto=new Image();foto.src=fotoPersonalizada||fotos.imagem;await foto.decode();const logos=new Image();logos.src=marcas.imagem;await logos.decode();if(!ativo)return;const img=new Image();img.onload=()=>{if(!ativo||!canvas.current)return;const c=canvas.current.getContext('2d');if(!c)return;const w=1080,h=1400;c.clearRect(0,0,w,h);c.fillStyle='#f6f8f0';c.fillRect(0,0,w,h);c.fillStyle='#103d42';c.fillRect(0,0,w,18);c.drawImage(logos,logos.naturalWidth*280/1102,logos.naturalHeight*90/1428,logos.naturalWidth*560/1102,logos.naturalHeight*185/1428,280,52,520,172);
 function texto(t:string,y:number,tamanho:number,cor='#103d42',peso='700'){c!.font=`${peso} ${tamanho}px Arial`;c!.fillStyle=cor;c!.textAlign='center';c!.fillText(caixaAlta(t),540,y,980);}
 function linhas(t:string,x:number,y:number,max:number,tam:number,cor:string,maxLinhas=3){let partes:string[]=[];let font=tam;do{c!.font=`700 ${font}px Arial`;partes=[];let linha='';for(const palavra of t.split(/\s+/)){const proxima=linha?linha+' '+palavra:palavra;if(c!.measureText(proxima).width>max&&linha){partes.push(linha);linha=palavra;}else linha=proxima;}if(linha)partes.push(linha);if(partes.length<=maxLinhas||font<=10)break;font--;}while(font>9);c!.fillStyle=cor;c!.textAlign='left';partes.forEach((linha,i)=>c!.fillText(linha,x,y+i*font*1.25,max));}

 texto('ENTREGA DE',325,76,'#103d42','400');texto('MUDAS',430,108);c.strokeStyle='#4a9551';c.lineWidth=5;c.beginPath();c.roundRect(110,478,860,94,24);c.stroke();texto(item.culturas&&item.culturas!=='A DEFINIR'?item.culturas:'CULTURAS A DEFINIR',538,36);
 texto(`${quantidadeAgenda(item.quantidade)?quantidadeAgenda(item.quantidade).toLocaleString('pt-BR')+' MUDAS':item.quantidade||'QUANTIDADE A DEFINIR'}`,617,34);
 const indices=[...new Set((item.culturas||'').split(/[/;,]/).map(t=>{const s=t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return /cafe|arabica|conilon/.test(s)?0:/citros|laranja|limao|tangerina/.test(s)?1:/cacau/.test(s)?2:/banana/.test(s)?3:/maracuja/.test(s)?4:/pimenta/.test(s)?5:/abacate/.test(s)?6:/manga/.test(s)?7:/goiaba/.test(s)?8:/palmito|palmacea|pupunha/.test(s)?9:/uva/.test(s)?10:/hortali|horticul/.test(s)?11:-1;}).filter(n=>n>=0))];
 function fotoSemDistorcao(im:HTMLImageElement,sx:number,sy:number,sw:number,sh:number,dx:number,dy:number,dw:number,dh:number){const r=recorteProporcional(sx,sy,sw,sh,dw,dh);c!.drawImage(im,r.x,r.y,r.largura,r.altura,dx,dy,dw,dh);}
 c.save();c.beginPath();c.roundRect(56,930,968,340,22);c.clip();
 if(fotoPersonalizada)fotoSemDistorcao(foto,0,0,foto.naturalWidth,foto.naturalHeight,56,930,968,340);
 else if(indices.length){const pw=foto.naturalWidth/4,ph=foto.naturalHeight/3;indices.forEach((n,i)=>{const largura=968/indices.length;fotoSemDistorcao(foto,(n%4)*pw+6,Math.floor(n/4)*ph+6,pw-12,ph-12,56+i*largura,930,largura- (i<indices.length-1?4:0),340);});}
 else fotoSemDistorcao(img,0,600,682,180,56,930,968,340);c.restore();c.fillStyle='#4b9955';c.beginPath();c.roundRect(56,655,968,245,24);c.fill();c.fillStyle='#103d42';c.beginPath();c.roundRect(56,655,285,245,24);c.fill();c.fillStyle='#fff';c.textAlign='center';c.font='700 24px Arial';c.fillText('DATA',207,710);const numeroData=chaveDataAgenda(data);const dataTexto=numeroData&&numeroData>10000000?String(numeroData).replace(/^(\d{4})(\d{2})(\d{2})$/,'$3/$2/$1'):caixaAlta(data||'A DEFINIR');let tamData=37;while(tamData>16){c.font=`700 ${tamData}px Arial`;if(c.measureText(dataTexto).width<250)break;tamData--;}c.fillText(dataTexto,207,770,250);
 c.textAlign='left';c.font='700 34px Arial';c.fillStyle='#fff';c.fillText(caixaAlta(`Horário: ${horario||'A DEFINIR'}`),385,710,590);c.fillText(caixaAlta(item.municipio),385,760,590);
 const local=caixaAlta(endereco||'LOCAL A DEFINIR');let font=30;while(font>16&&local.length*font*.55>590*3)font--;linhas(local,385,810,590,font,'#fff',3);
 c.fillStyle='#fff';c.fillRect(0,1290,1080,110);c.fillStyle='#4a9551';c.fillRect(56,1290,968,3);c.drawImage(logos,logos.naturalWidth*90/1102,logos.naturalHeight*1260/1428,logos.naturalWidth*940/1102,logos.naturalHeight*140/1428,204,1300,672,100);setPronto(true);};img.onerror=()=>{if(ativo)setErro('Não foi possível carregar o modelo do convite.');};img.src=layout.imagem;}).catch(()=>{if(ativo)setErro('Não foi possível carregar o modelo.');});return()=>{ativo=false;};},[item,data,horario,endereco,fotoPersonalizada]);
 function baixar(){if(!pronto||!canvas.current)return;const a=document.createElement('a');a.download=`convite-entrega-${item.municipio.replace(/[^a-z0-9]/gi,'-')}.png`;a.href=canvas.current.toDataURL('image/png');document.body.appendChild(a);a.click();a.remove();}
 return createPortal(<div className="agenda-overlay fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-black/40 p-4 backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-label="Convite da entrega" className="max-h-[94dvh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold">CONVITE · {caixaAlta(item.municipio)}</h2><button type="button" aria-label="Fechar convite" onClick={fechar}>✕</button></div><div className="grid gap-5 sm:grid-cols-2"><div><label className="block text-sm font-bold">Data do convite<input value={data} maxLength={100} onChange={e=>setData(e.target.value)} className="mt-1 h-11 w-full rounded-lg border px-3"/></label><label className="mt-3 block text-sm font-bold">Horário<input type="time" value={horario} onChange={e=>setHorario(e.target.value)} className="mt-1 h-11 w-full rounded-lg border px-3"/></label><label className="mt-3 block text-sm font-bold">Local / endereço<textarea value={endereco} maxLength={300} rows={3} onChange={e=>setEndereco(caixaAlta(e.target.value))} className="mt-1 w-full rounded-lg border p-3"/></label><label className="mt-3 block text-sm font-bold">Foto da muda (opcional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>5*1024*1024){setErro('Escolha uma imagem de até 5 MB.');return;}const leitor=new FileReader();leitor.onload=()=>setFotoPersonalizada(String(leitor.result));leitor.readAsDataURL(f);}} className="mt-1 block w-full text-xs"/></label><p className="mt-2 text-xs text-slate-500">Fotos automáticas ilustrativas por cultura. Você pode usar uma foto própria.</p><p className="mt-3 text-xs text-slate-500">Ajustes nesta prévia valem apenas para o convite. Para atualizar a agenda, use Editar.</p>{erro&&<p role="alert">{erro}</p>}<button type="button" disabled={!pronto} onClick={baixar} className="mt-5 rounded-lg bg-emerald-800 px-5 py-3 font-bold text-white disabled:opacity-50">{pronto?'BAIXAR CONVITE PNG':'PREPARANDO…'}</button></div><canvas ref={canvas} width={1080} height={1400} aria-label="Prévia do convite da entrega" className="h-auto w-full rounded-lg border"/></div></section></div>,document.body);
}
