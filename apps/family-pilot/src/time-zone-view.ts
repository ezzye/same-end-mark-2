import {deviceTimeZone, isTimeZone, timeZones} from './local-time';
import type {Person} from './person-store';

export const timeZoneCopy = {
  device: (zone:string) => `This device (${zone.replaceAll('_', ' ')})`,
} as const;

type TimeZoneOptions = {
  store:{load():Promise<Person>; setTimeZone(zone:unknown):Promise<Person>};
  select:HTMLSelectElement;
  changed?():void;
};

/** The time zone a person reads times in, chosen under People. Until they choose, it follows the device. */
export function createTimeZoneView({store, select, changed}:TimeZoneOptions) {
  let chosen:string|undefined;
  const device = deviceTimeZone();
  const option = (value:string, label:string) => {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    return node;
  };
  select.replaceChildren?.(option('', timeZoneCopy.device(device)), ...timeZones().map(zone => option(zone, zone.replaceAll('_', ' '))));
  const apply = (person:Person) => {
    chosen = isTimeZone(person.timeZone) ? person.timeZone : undefined;
    select.value = chosen ?? '';
    changed?.();
  };
  select.onchange = () => {
    const value = select.value;
    chosen = isTimeZone(value) ? value : undefined;
    changed?.();
    void store.setTimeZone(value).then(apply);
  };
  void store.load().then(apply);
  return {zone: () => chosen ?? device};
}
