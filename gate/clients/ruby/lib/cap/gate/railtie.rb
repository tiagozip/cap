module Cap
  module Gate
    class Railtie < Rails::Railtie
      initializer "cap_gate.middleware" do |app|
        app.middleware.insert_before(0, Cap::Gate::Middleware) if ENV["CAP_GATE_URL"].to_s != ""
      end
    end
  end
end
