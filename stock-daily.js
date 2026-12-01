'use strict';
// Admin page 7: remaining stock per day for each branch over a date range.
const stockDailyMaxDays=92;
function stockDailyAllowed(){return typeof stockOverviewAllowed==='function'&&stockOverviewAllowed();}
function stockDailyLocalDate(){return typeof localDateString==='function'?localDateString():new Date().toISOString().slice(0,10);}
function stockDailyShort(date){const [,m,d]=date.split('-');return d+'/'+m;}
function stockDailyBranches(){
  const selected=$w('stockDailyBranch').value||'ALL';
  return Object.entries(workflow.branches).filter(([id])=>selected==='ALL'||selected===id).sort(compareStockOverviewBranches);
}
function openStockDaily(){
  if(!stockDailyAllowed()){resetStockDaily();return;}
  const select=$w('stockDailyBranch'),previous=select.value;
  const branches=Object.entries(workflow.branches).sort(compareStockOverviewBranches);
  select.innerHTML='<option value="ALL">ทุกสาขา (เรียงตามรหัส)</option>'+branches.map(([id,name])=>`<option value="${esc(id)}">${esc(name)} (${esc(id)})</option>`).join('');
  select.value=[...select.options].some(o=>o.value===previous)?previous:(branches[0]?.[0]||'ALL');
  const today=stockDailyLocalDate();
  if(!$w('stockDailyEnd').value)$w('stockDailyEnd').value=today;
  if(!$w('stockDailyStart').value)$w('stockDailyStart').value=today.slice(0,8)+'01';
  renderStockDaily();
}
function resetStockDaily(){$w('stockDailyOutput').innerHTML='';$w('stockDailySummary').textContent='';}
function stockDailyCellText(c,setting,code){
  return stockOverviewUnits(c,setting,code).map(u=>fmt(u.value)+' '+u.label).join(' ');
}
// Builds one table model per branch: rows by material, one value per date.
function stockDailyModel(){
  const start=normalizedDate($w('stockDailyStart').value),end=normalizedDate($w('stockDailyEnd').value);
  if(start>end)throw Error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
  const dates=dateRange(start,end);
  if(dates.length>stockDailyMaxDays)throw Error('เลือกช่วงเวลาได้ไม่เกิน '+stockDailyMaxDays+' วัน');
  const search=$w('stockDailySearch').value.trim().toLocaleLowerCase();
  const entries=orderedCountEntries().filter(([code,s])=>(code+' '+s.name).toLocaleLowerCase().includes(search));
  const branches=stockDailyBranches().map(([id,name])=>{
    const snaps=dates.map(day=>({day,...stockOverviewSnapshot(id,day)}));
    return {id,name,snaps};
  });
  return {start,end,dates,entries,branches};
}
function stockDailyCell(snap,setting,code){
  const c=snap.counts[code];
  if(!snap.date)return {kind:'none'};
  if(c?.unitReview)return {kind:'review'};
  if(c?.qty==null||!Number.isFinite(c.qty))return {kind:'none'};
  return {kind:snap.current?'exact':'carried',text:stockDailyCellText(c,setting,code),units:stockOverviewUnits(c,setting,code),from:snap.date};
}
function renderStockDaily(){
  resetStockDaily();
  if(!stockDailyAllowed())return;
  try{
    const m=stockDailyModel();
    if(!m.branches.length||!m.entries.length){$w('stockDailySummary').textContent='ไม่พบสาขาหรือวัตถุดิบตามตัวกรอง';return;}
    $w('stockDailyOutput').innerHTML=m.branches.map(b=>{
      const head='<tr><th>วัตถุดิบ / หน่วย</th>'+b.snaps.map(s=>{
        const known=m.entries.filter(([code])=>{const c=s.counts[code];return s.current&&c?.qty!=null&&!c.unitReview;}).length;
        return `<th title="${esc(s.day)}">${esc(stockDailyShort(s.day))}<small>${s.current?'นับแล้ว '+known+'/'+m.entries.length:'ไม่ได้บันทึก'}</small></th>`;
      }).join('')+'</tr>';
      const body=m.entries.map(([code,set])=>{
        const unit=countUnits(set,code)[0];
        return `<tr><td>${esc(set.name)}<small>${esc(code)} · ${esc(unit.label)}</small></td>`+b.snaps.map(s=>{
          const cell=stockDailyCell(s,set,code);
          if(cell.kind==='review')return '<td class="pending">รอตรวจหน่วย</td>';
          if(cell.kind==='none')return '<td class="pending">—</td>';
          const inner=cell.units.map(u=>`<div>${esc(fmt(u.value))} ${esc(u.label)}</div>`).join('');
          return cell.kind==='exact'?'<td>'+inner+'</td>':`<td class="sd-carried" title="ยังไม่ได้บันทึกวันนี้ ใช้ยอดล่าสุดวันที่ ${esc(cell.from)}">${inner}</td>`;
        }).join('')+'</tr>';
      }).join('');
      return `<section class="sd-branch"><h3>${esc(b.name)} (${esc(b.id)})</h3><div class="sd-scroll"><table class="stock-overview-table stock-daily-table"><thead>${head}</thead><tbody>${body}</tbody></table></div></section>`;
    }).join('');
    $w('stockDailySummary').textContent=`${m.branches.length} สาขา · ${m.dates.length} วัน · ${m.entries.length} วัตถุดิบ · ตัวเลขปกติ = นับในวันนั้น, ตัวเอียงจาง = ยังไม่ได้นับวันนั้น ใช้ยอดล่าสุดก่อนหน้า, — = ยังไม่มีประวัติ`;
  }catch(e){$w('stockDailySummary').textContent=e.message;}
}
function exportStockDaily(){
  if(!stockDailyAllowed())return;
  try{
    if(typeof XLSX==='undefined')throw Error('ไม่พบตัวส่งออก Excel กรุณาโหลดหน้าเว็บใหม่');
    const m=stockDailyModel();
    if(!m.branches.length||!m.entries.length)throw Error('ไม่มีข้อมูลตามตัวกรองที่เลือกให้ส่งออก');
    const book=XLSX.utils.book_new(),used=new Set();
    for(const b of m.branches){
      const pair=a=>a.flatMap(x=>[x,'']);
      const rows=[['สต็อกคงเหลือรายวัน · '+b.name+' ('+b.id+')'],['ช่วง '+m.start+' ถึง '+m.end+' · ยอดนับจริงตามหน้า 3 · ตัวเลขแยกจากหน่วย · แต่ละวันมี 2 คอลัมน์ หน่วยหลัก/หน่วยย่อย · ช่องว่าง = ยังไม่มีประวัติหรือไม่มีหน่วยย่อย'],
        ['รหัสวัตถุดิบ','วัตถุดิบ','หน่วยหลัก','หน่วยย่อย',...pair(m.dates)],
        ['','','','สถานะยอดของวัน',...pair(b.snaps.map(sn=>sn.current?'นับแล้ว':sn.date?'ใช้ยอดล่าสุด '+sn.date:'ไม่มีประวัติ'))],
        ['','','','',...m.dates.flatMap(()=>['จำนวนหน่วยหลัก','จำนวนหน่วยย่อย'])]];
      for(const [code,set] of m.entries){
        const unitList=countUnits(set,code);
        const cells=b.snaps.map(sn=>stockDailyCell(sn,set,code));
        rows.push([code,set.name,unitList[0]?.label||'',unitList[1]?.label||'',...cells.flatMap(c=>c.kind==='review'?['รอตรวจหน่วย',null]:[c.units?.[0]?.value??null,c.units?.[1]?.value??null])]);
      }
      const sheet=XLSX.utils.aoa_to_sheet(rows);
      sheet['!cols']=[{wch:14},{wch:42},{wch:20},{wch:18},...m.dates.flatMap(()=>[{wch:15},{wch:15}])];
      sheet['!merges']=[{s:{r:0,c:0},e:{r:0,c:5}},{s:{r:1,c:0},e:{r:1,c:9}},...m.dates.flatMap((_,k)=>[{s:{r:2,c:4+k*2},e:{r:2,c:5+k*2}},{s:{r:3,c:4+k*2},e:{r:3,c:5+k*2}}])];
      let name=(b.name+' '+b.id).replace(/[\[\]:*?\/\\]/g,'').slice(0,31)||b.id,n=2;
      while(used.has(name.toLowerCase())){name=name.slice(0,28)+' '+n++;}
      used.add(name.toLowerCase());
      XLSX.utils.book_append_sheet(book,sheet,name);
    }
    const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'});
    const selected=$w('stockDailyBranch').value||'ALL';
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link=document.createElement('a');link.href=url;link.download=`สต็อกคงเหลือรายวัน_${m.start}_ถึง_${m.end}_${selected==='ALL'?'ทุกสาขา':selected}.xlsx`;
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){appAlert(e.message);}
}
