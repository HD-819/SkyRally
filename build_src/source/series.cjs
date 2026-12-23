// The same game boundaries and score history drive solo play and room snapshots.
function create({target,bestOf}={}){
 return {target:[7,15,21].includes(target)?target:7,bestOf:bestOf===3?3:1,wins:[0,0],results:[]}
}
function record(series,score){
 const winner=score.indexOf(series.target)
 if(winner<0)return false
 series.results.push([...score])
 series.wins[winner]++
 return true
}
function complete(series){return series.wins.some(n=>n*2>series.bestOf)}
module.exports={create,record,complete}
