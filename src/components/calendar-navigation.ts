export type CalendarNavigationRequest = {
  controller: AbortController;
  sequence: number;
};

export class CalendarNavigationCoordinator {
  private sequence = 0;
  private activeController: AbortController | null = null;
  private initialTargetAbandoned = false;

  start(): CalendarNavigationRequest {
    this.activeController?.abort();
    const controller = new AbortController();
    const request = { controller, sequence: this.sequence + 1 };
    this.sequence = request.sequence;
    this.activeController = controller;
    return request;
  }

  invalidate(): void {
    this.activeController?.abort();
    this.activeController = null;
    this.sequence += 1;
  }

  abandonUserNavigation(): void {
    this.invalidate();
    this.initialTargetAbandoned = true;
  }

  consumeInitialTarget(): void {
    this.initialTargetAbandoned = true;
  }

  initialTargetMayRetry(): boolean {
    return !this.initialTargetAbandoned;
  }

  isCurrent(request: CalendarNavigationRequest): boolean {
    return this.sequence === request.sequence && !request.controller.signal.aborted;
  }

  dispose(): void {
    this.invalidate();
  }
}
