import { chargerRecueil } from '../services/demonstration';
import React, {useEffect, useRef, useState} from 'react';
import {langueCourante,t} from '../services/langue';
import LienRecueil from './LienRecueil';
import {AppStep} from '../types';
const bilingue=(fr:string,en:string)=>langueCourante()==='fr'?fr:en;
const images=(nom:string)=>import.meta.env.BASE_URL+'images-demonstration/'+nom+'.webp';
const pages=[
 ['Une entrée en culbutes','d9f89e4a6065864759ca','Le soleil était haut dans le ciel quand une forme bondissante et pleine d\'énergie fit son entrée dans le bureau de Madame Odette.'],
 ['La mémoire des mains','b9afa9cb607ec7b2d7f3','Si on me dit comment faire un nouveau nœud avec une liane, j\'oublie tout de suite.'],
 ['La banane mimée','12fbccb2355f559fdfc6','Sans un mot, juste avec ses gestes, il raconta l\'histoire d\'un petit singe qui avait trouvé une banane magique.'],
 ['Un panier pour Odette','09e1c79d15cc7c7869bc','Il tendit à la chouette un petit panier tressé avec une habileté incroyable.'],
 ['Le poids de la performance','ed3e232baeec2b63e5e8','Gaston fit un saut périlleux de joie. Mais en atterrissant, son visage devint sérieux.'],
 ['Un instant immobile','9af4ceb2035868c718f1','Gaston s\'assit, et pour la première fois, il resta immobile, perdu dans ses pensées.'],
 ['Sa propre cadence','27084615a0fcb39e64bb','En quittant le baobab, il marcha lentement, se balançant au rythme d\'un nouveau refrain intérieur.']
];
export async function exemple() {
  const projet = await chargerRecueil();
  projet.scenes.slice(0, pages.length).forEach((scene, i) => {
    const passage = pages[i][2];
    if (scene.originalTextExcerpt.includes(passage)) scene.momentIllustration = passage;
  });
  return projet;
}
export function BarreLecture({id}:{id:string}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const fermer=(e:Event)=>{
   const esc=e instanceof KeyboardEvent && e.key==='Escape';
   if(e instanceof KeyboardEvent&&!esc)return;
   document.querySelectorAll<HTMLDetailsElement>('.filtrer-etat[open],.decisions[open],.conseil-etape[open],.outils-mobile[open],.menu-accueil[open]').forEach(d=>{
    if(!esc&&d.contains(e.target as Node))return;
    if(document.querySelector('dialog[open],[aria-modal=true]'))return;
    d.open=false;
    if(esc)d.querySelector('summary')?.focus()
   })
  };
  document.addEventListener('pointerdown',fermer);document.addEventListener('keydown',fermer);
  return ()=>{document.removeEventListener('pointerdown',fermer);document.removeEventListener('keydown',fermer)}
 },[]);
 const [long,setLong]=useState(false);
 useEffect(()=>{
  let frame=0;
  const update=()=>{frame=0; const y=window.scrollY, max=document.documentElement.scrollHeight-innerHeight;
   ref.current?.style.setProperty('--avance',String(max>0?Math.min(1,Math.max(0,y/max)):0));
   setLong(y>innerHeight*.72);document.body.classList.toggle('defile',y>35)};
  const queue=()=>{if(!frame)frame=requestAnimationFrame(update)};
  const obs=new ResizeObserver(queue);obs.observe(document.body);
  window.addEventListener('scroll',queue,{passive:true});window.addEventListener('resize',queue);queue();
  return ()=>{obs.disconnect();cancelAnimationFrame(frame);window.removeEventListener('scroll',queue);window.removeEventListener('resize',queue)}
 },[id]);
 return <div ref={ref} className="mesure"><span/>{long&&<button type="button" aria-label={bilingue('Revenir en haut','Back to top')} onClick={()=>{window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});document.querySelector<HTMLElement>('#contenu-principal')?.focus({preventScroll:true})}}><i className="fas fa-arrow-up"/></button>}</div>
}
export const mots=(fr:string,en:string)=>bilingue(fr,en);
export const parcours=()=>[
 {id:AppStep.UPLOAD,nom:mots("Manuscrit","Manuscript"),action:mots("Relisez le texte importé","Check your manuscript"),verbe:mots("Importez votre manuscrit","Import your manuscript"),detail:mots("Déposez un fichier ou collez votre récit. Relisez le début et la fin avant de lancer l’analyse.","Upload a file or paste your story. Check the first and last lines before running the analysis."),preuve:mots("Deux extraits du manuscrit","Gaston’s story, ready for review")},
 {id:AppStep.REVIEW_CHARS,nom:mots("Personnages","Characters"),action:mots("Vérifiez les descriptions et choisissez qui illustrer.","Check descriptions and choose who to illustrate."),verbe:mots("Donnez un visage aux personnages","Choose your characters’ appearance"),detail:mots("L’IA repère les personnages du récit. Corrigez leurs fiches pour retrouver les mêmes traits d’une scène à l’autre.","AI identifies your cast. Edit their descriptions to keep each character consistent across scenes."),preuve:"Gaston & Madame Odette"},
 {id:AppStep.REVIEW_ENVIRONMENTS,nom:mots("Décors","Settings"),action:mots("Précisez les lieux et choisissez les décors à illustrer.","Describe the locations and choose which ones to illustrate."),verbe:mots("Fixez les détails du décor","Define your settings"),detail:mots("Repérez les lieux qui reviennent. Dans le bureau d’Odette, la fenêtre ronde doit rester reconnaissable.","Review recurring locations. In Odette’s office the round window should stay recognisable."),preuve:mots("Le bureau de Madame Odette","Madame Odette’s office")},
 {id:AppStep.GENERATION_HUB,nom:mots("Références","References"),action:mots("Comparez les modèles qui guideront les illustrations.","Compare the visual references for your illustrations."),verbe:mots("Comparez les images de référence","Compare reference images"),detail:mots("À partir des fiches, l’IA crée les portraits et les décors. Comparez ces modèles avant de les utiliser pour les scènes.","AI creates portraits and settings from your descriptions. Review the images used as visual references throughout the book."),preuve:mots("Deux personnages et leur décor","Two characters and their setting")},
 {id:AppStep.SCENE_REVIEW,nom:mots("Scènes","Scenes"),action:mots("Vérifiez l’ordre des scènes et le passage choisi pour chaque image.","Check scene order and the passage selected for each image."),verbe:mots("Choisissez les moments à illustrer","Choose moments to illustrate"),detail:mots("L’IA propose un découpage du récit. Ajoutez une scène ou modifiez le passage à illustrer, par exemple le geste du panier.","AI breaks the story into scenes. Add a scene or change the moment to illustrate, such as the gift of the basket."),preuve:mots("Scènes 3 à 5 du récit","Scenes 3 to 5")},
 {id:AppStep.SCENE_GALLERY,nom:mots("Illustrations","Illustrations"),action:mots("Comparez chaque image au texte, puis validez-la ou signalez une correction.","Check each image against the story, then approve it or flag a correction."),verbe:mots("Vérifiez chaque illustration","Review every illustration"),detail:mots("Comparez la scène générée au passage surligné. Ici, Gaston doit tendre le panier à Odette. Si le geste est inversé, demandez une correction.","Check each generated image against the highlighted text. Here, Gaston must hand the basket to Odette. If reversed, flag it for correction."),preuve:mots("Scène 4 · Un panier pour Odette","Scene 4 · A basket for Odette")},
 {id:AppStep.FINAL_BOOK,nom:mots("Livre","Book"),action:mots("Feuilletez votre livre avant de choisir son format d’export.","Read through your book before choosing an export format."),verbe:mots("Feuilletez et exportez votre livre","Read and export your book"),detail:mots("Vérifiez le rythme des doubles pages. Téléchargez le PDF pour l’impression, l’EPUB pour une liseuse ou le HTML pour un navigateur.","Review the spreads. Download a PDF for print, EPUB for an e-reader or HTML for a browser."),preuve:mots("Le livre mis en page","The finished book")}
];
function LivreOuvert({folio=3}:{folio?:number}){
 const [title,img,phrase]=pages[folio];
 return <div className="double" lang="fr"><img src={images(img)} alt={title}/><div><span>Gaston le Gibbon</span><h2>{title}</h2><blockquote>« {phrase} »</blockquote><i>{folio+1}</i></div></div>
}
function VisuelEtape({n}:{n:number}){
 const gaston='a8c13ab4754038575ae7',odette='01abefbbdccf038a2fd8',bureau='dd8d57659fe9c8a9ea07';
 if(n===6)return <div className="exemplaire"><LivreOuvert/></div>;
 if(n===0)return <div className="feuillet" lang="fr"><strong>Gaston le Gibbon</strong><p>{pages[0][2]}</p><p>« J’adore le mime et le théâtre, ajouta-t-il. Et j’aime aussi fabriquer des choses. Tenez. »</p></div>;
 if(n===4)return <ol className="index-scenes" lang="fr">{pages.slice(2,5).map(([title,img],i)=><li key={img}><img src={images(img)} alt=""/><span>0{i+3}</span>{title}</li>)}</ol>;
 if(n===5)return <div className="preuve-geste"><img src={images(pages[3][1])} alt={pages[3][0]}/><q lang="fr">{pages[3][2]}</q></div>;
 return <div className={'modeles modeles-'+n}>{(n===1?[gaston,odette]:n===2?[bureau]:[gaston,odette,bureau]).map(img=><img key={img} src={images(img)} alt={img===gaston?'Gaston':img===odette?'Madame Odette':mots('Bureau','Office')}/>)}</div>
}
export function Ouverture({creer,essayer,ouvrir,stockage,aide,retour,reprise}:{reprise?:React.ReactNode;retour?:number;creer:()=>void;essayer:()=>void;ouvrir:(n?:number)=>Promise<void>;stockage:string;aide:()=>void}){
 const [n,setN]=useState(retour??0),[charge,busy]=useState(false),[ouvert,deplier]=useState(retour!==undefined);
 const depart=useRef<[number,number] | null>(null),toggle=useRef<HTMLButtonElement>(null),zone=useRef<HTMLDivElement>(null);
 useEffect(()=>{
   if(retour===undefined)return;
   const frame=requestAnimationFrame(()=>{toggle.current?.focus({preventScroll:true});zone.current?.scrollIntoView({block:'start',behavior:'instant'})});
   return ()=>cancelAnimationFrame(frame)
 },[]);
 // Le groupe de départ reste centré sur le livre. La reprise n’entre pas
 // dans le calcul et ne déplace ni le titre ni les boutons déjà connus.
 const entete=useRef<HTMLElement>(null);
 React.useLayoutEffect(()=>{
   const section=entete.current;
   const texte=section?.querySelector<HTMLElement>('.incipit');
   const livre=section?.querySelector<HTMLElement>('.demo-livre');
   if(!section || !texte || !livre) return;
   const ajuster=()=>section.style.setProperty('--retrait-intro',Math.max(0,(livre.offsetHeight-texte.offsetHeight)/2)+'px');
   const taille=new ResizeObserver(ajuster);
   taille.observe(texte);taille.observe(livre);ajuster();
   return ()=>taille.disconnect();
 },[]);
 const plan=parcours(),fiche=plan[n];
 const exempleLocal=async(i:number)=>{if(charge)return;busy(true);try{await ouvrir(i)}finally{busy(false)}};
 const montrer=(i:number)=>setN(Math.max(0,Math.min(6,i)));
 const reagir=(v:boolean)=>{
   deplier(v);
   if(v)requestAnimationFrame(()=>{const r=zone.current?.getBoundingClientRect();if(r&&r.bottom>innerHeight-20)window.scrollTo({top:Math.max(0,scrollY+r.top-12),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})});
   else toggle.current?.focus({preventScroll:true});
 };
 return <div className="ouverture">
 <section ref={entete} className="front" aria-labelledby="accueil-titre">
 <div className="incipit">
 <h1 id="accueil-titre">{mots("Transformez votre","Turn your story")}<br/>{mots("récit en "," into ")}<em>{mots("livre illustré","an illustrated book")}</em></h1>
 <p>{mots("Importez votre texte. L’IA repère les personnages et les lieux, puis illustre chaque scène. Vous corrigez les images et exportez votre livre en PDF ou EPUB.","Import your text. AI identifies characters and settings and illustrates each scene. Review the pictures and export your book as PDF or EPUB.")}</p>
 <div className="depart"><button className="action-principale" onClick={creer}>{mots("Importer mon texte","Import my text")} <i className="fas fa-arrow-right"/></button>
 <button className="lien" aria-busy={charge} disabled={charge} onClick={()=>exempleLocal(0)}>{charge?mots('Ouverture…','Opening…'):mots("Essayer avec un exemple","Try a sample story")}</button></div>
 <small>{mots("L’exemple est déjà illustré. Vous pouvez l’essayer sans clé IA.","The sample is already illustrated. No AI key needed.")}</small></div>
 {reprise}
 <figure className="exemplaire demo-livre"><LivreOuvert/>
 <figcaption><span>{mots("Extrait du Grand Baobab","The Great Baobab")}</span><button type="button" className="lien" disabled={charge} onClick={()=>exempleLocal(6)}>{mots("Feuilleter le livre","Read the book")} <i className="fas fa-arrow-right"/></button></figcaption>
 </figure>
 </section>
 <div className="guide" ref={zone} onKeyDown={e=>{if(ouvert&&e.key==='Escape'){e.preventDefault();reagir(false)}}}>
 <h2><button className="parcours-toggle" ref={toggle} type="button" aria-expanded={ouvert} aria-controls="etapes-creation" onClick={()=>reagir(!ouvert)}>
 <i aria-hidden="true" className="indicateur">{ouvert?"−":"+"}</i><span>{mots('Les 7 étapes de création','The 7 steps to a book')}</span><small>{ouvert?mots('Replier','Collapse'):mots('Du manuscrit à l’export','From manuscript to export')}</small></button></h2>
 <section role="region" aria-label={mots('Étapes de création','Creation steps')} aria-roledescription={mots('carrousel','carousel')} id="etapes-creation" hidden={!ouvert}
 onKeyDown={e=>{let i=({'ArrowLeft':n-1,'ArrowRight':n+1,'Home':0,'End':6} as Record<string,number>)[e.key];if(i!==undefined){e.preventDefault();montrer(i);if((e.target as HTMLElement).closest('.sommaire-guide'))zone.current?.querySelectorAll<HTMLButtonElement>('.sommaire-guide button')[Math.max(0,Math.min(i,6))]?.focus()}}}>
 <div className="sommaire-guide" role="group" aria-label={mots('Aller à une étape','Jump to step')}>{plan.map((p,i)=><button type="button" key={p.id} aria-current={i===n?'step':undefined} tabIndex={i===n?0:-1} aria-label={(i+1)+' · '+p.nom} onClick={()=>montrer(i)}><b>{i+1}</b><span>{p.nom}</span></button>)}</div>
 <div className="page-guide" onTouchStart={e=>{depart.current=[e.touches[0].clientX,e.touches[0].clientY]}} onTouchEnd={e=>{if(!depart.current)return;let dx=e.changedTouches[0].clientX-depart.current[0],dy=e.changedTouches[0].clientY-depart.current[1];if(Math.abs(dx)>Math.max(48,Math.abs(dy)*1.3))montrer(n+(dx<0?1:-1));depart.current=null}}>
 <div className="texte-guide">
 <div className="pilotage"><button type="button" aria-label={mots('Étape précédente','Previous step')} aria-disabled={n===0} onClick={()=>montrer(n-1)}><i className="fas fa-chevron-left"/></button><span>{mots('Étape ','Step ')}{n+1} / 7</span><button type="button" aria-label={mots('Étape suivante','Next step')} aria-disabled={n===6} onClick={()=>montrer(n+1)}><i className="fas fa-chevron-right"/></button></div>
 <div aria-live="polite" aria-atomic="true" role="group" aria-roledescription={mots('diapositive','slide')} aria-label={n+1+' / 7'}><h3>{fiche.verbe}</h3><p>{fiche.detail}</p></div>
 <button className="lien ouvrir-etape" disabled={charge} onClick={()=>exempleLocal(n)}>{mots("Ouvrir cette étape dans l’exemple","Open this step in the sample")} <i className="fas fa-arrow-right"/></button>
 </div>
 {ouvert&&<figure key={n} className="specimen"><VisuelEtape n={n}/><figcaption>{fiche.preuve}</figcaption></figure>}</div>
 </section></div>
 <details className="questions"><summary>{mots("Quels fichiers puis-je importer ?","Which files can I import?")}</summary><p>{mots("Copiez votre texte ou importez un fichier Word, LibreOffice, TXT, Markdown ou PDF avec texte sélectionnable. Pour un PDF, seules les 500 premières pages sont lues.","Paste your text or use Word, LibreOffice, TXT, Markdown or a text-based PDF. Only the first 500 PDF pages are read.")}</p></details>
 <details className="questions"><summary>{mots("Ai-je besoin d’un accès IA ?","Do I need AI access?")}</summary><p>{mots("Pour créer de nouvelles images, le studio utilise un fournisseur d’IA dont les tarifs dépendent du modèle. Pour analyser votre propre texte, configurez l’accès IA dans le menu. Vous pouvez explorer l’exemple déjà illustré sans clé.","New images require an AI provider and costs vary by model. To analyse your own text, set up AI access in the menu. You can explore the illustrated sample without a key.")} {stockage}</p></details>
 <footer className="sommaire"><button className="lien" onClick={essayer}>{mots('Suivre le tutoriel avec Gaston','Start the Gaston tutorial')}</button><button className="lien" onClick={aide}>{t("Aide")}</button><LienRecueil className="lien"/></footer></div>
}
