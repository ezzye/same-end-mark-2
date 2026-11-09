import {deliverySettings} from '../delivery-policy.mjs';
import {AdaptiveDeliveryPolicy} from './adaptive-delivery';

// One startup snapshot; room replacement and engine renewal have distinct semantics.
export class RoomDeliveryPolicy {
  private readonly settings: ReturnType<typeof deliverySettings>;
  private policy: AdaptiveDeliveryPolicy;

  constructor(settings?:unknown) {
    this.settings=deliverySettings(settings);
    this.policy=new AdaptiveDeliveryPolicy(this.settings);
  }
  get current() { return this.policy; }
  leave(preserveFeed:boolean) {
    if(!preserveFeed)this.policy=new AdaptiveDeliveryPolicy(this.settings);
  }
  renewEngine() {
    this.policy.resetMeasurementGeneration();
    return this.policy.generationSink();
  }
}
