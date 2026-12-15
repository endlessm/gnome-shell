import * as Main from './main.js';

export class ComponentManager {
    constructor() {
        this._allComponents = {};
        this._pendingComponents = {};
        this._activeComponents = new Set();
        this._enabledComponents = [];

        Main.sessionMode.connect('updated', () => {
            this._sessionModeUpdated().catch(logError);
        });

        this._sessionModeUpdated().catch(logError);
    }

    async _sessionModeUpdated() {
        const newEnabledComponents = Main.sessionMode.components;

        await Promise.allSettled([...newEnabledComponents
            .filter(name => !this._enabledComponents.includes(name))
            .map(name => this._enableComponent(name))]);

        this._enabledComponents
            .filter(name => !newEnabledComponents.includes(name))
            .forEach(name => this._disableComponent(name));

        this._enabledComponents = newEnabledComponents;
    }

    async _importComponent(name) {
        const module = await import(`./components/${name}.js`);
        return module.Component;
    }

    async _ensureComponent(name) {
        let component = this._allComponents[name];
        if (component)
            return component;

        if (Main.sessionMode.isLocked)
            return null;

        /* The import is asynchronous, so the session mode may change again
         * while it is pending. Share one in-flight creation per component,
         * otherwise a second instance would be created (e.g. a second
         * NetworkAgent failing to export its D-Bus interface). */
        this._pendingComponents[name] ??= (async () => {
            try {
                const constructor = await this._importComponent(name);
                const instance = new constructor();
                this._allComponents[name] = instance;
                return instance;
            } finally {
                delete this._pendingComponents[name];
            }
        })();

        return this._pendingComponents[name];
    }

    async _enableComponent(name) {
        const component = await this._ensureComponent(name);

        /* The session mode may have changed while the component was being
         * created; don't enable it if it is no longer wanted. Concurrent
         * callers share the same instance, so only enable it once. */
        if (component &&
            Main.sessionMode.components.includes(name) &&
            !this._activeComponents.has(name)) {
            this._activeComponents.add(name);
            component.enable();
        }
    }

    _disableComponent(name) {
        const component = this._allComponents[name];
        if (component == null)
            return;
        this._activeComponents.delete(name);
        component.disable();
    }
}
