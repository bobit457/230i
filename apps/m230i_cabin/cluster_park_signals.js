'use strict';
// Pure read-only adapter for the App Kit Car's existing watch handlers.
// Never opens another SOME/IP subscription and never infers Park from gear 0.
const SPEED='de.bmw.infotainment.vehicle.Vehicle2';
const GEAR='de.bmw.infrastructure.VehicleInformation';
const definitions={
    statusCarSpeed2:{iface:SPEED,key:'speedVehicleCentreOfGravity',parse:v=>v===0?0:null},
    statusGearboxDrive:{iface:GEAR,key:'statusActualStageDrive',parse:v=>v==='P'||v===1?'P':null},
    DataPowerTrain2:{iface:GEAR,key:'statusGearSelectionDrive',parse:v=>v==='P'||v===3?'P':null}
};
function parse(field,value){
    const d=definitions[field];
    return d.parse(value&&value[d.key]);
}
function withParkEvidence(Base){
    return class ParkEvidenceCar extends Base {
        _sync(now,atOnce){
            if(!this._parkEvidence){
                this._parkEvidence={};
                this._parkSourceWatch={};
                Object.keys(definitions).forEach(field=>{
                    const iface=definitions[field].iface;
                    const group=this.watches&&this.watches[iface];
                    const handle=group&&group[field];
                    if(typeof handle!=='function')return;
                    group[field]=value=>{
                        const entry=this.subs&&this.subs[iface];
                        // The app uses a fixed set of watches. If the kit replaces one,
                        // ignore notifications from this wrapper until an app restart.
                        if(entry && !this._parkSourceWatch[field])this._parkSourceWatch[field]=entry;
                        if(entry && entry===this._parkSourceWatch[field]){
                            const evidence={field,value:parse(field,value),at:Date.now(),watch:entry};
                            this._parkEvidence[field]=evidence;
                            if(this._parkListener)this._parkListener(evidence);
                        }
                        return handle(value);
                    };
                });
            }
            return super._sync(now,atOnce);
        }
        parkEvidence(field){
            const e=this._parkEvidence&&this._parkEvidence[field];
            const entry=this.subs&&this.subs[definitions[field].iface];
            return e&&entry===e.watch&&entry.sub&&entry.sub.available===true?e:null;
        }
        onParkEvidence(fn){this._parkListener=fn;}
    };
}
module.exports={SPEED,GEAR,definitions,parse,withParkEvidence};
